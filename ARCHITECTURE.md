# fhirtone — architecture proposal

> **Historical proposal (2026-12-01), not the current design.** The implementation went a different way:
> suites are packages (`package.json` + `cases/`), servers are `FHIRServer` classes, and there are no
> modules or adapter interfaces. For what fhirtone is today read the [README](README.md#how-it-works-suites-servers-runs),
> [docs/architecture.md](docs/architecture.md), [docs/suite-package.md](docs/suite-package.md) and
> [docs/server.md](docs/server.md). This file is kept for the reasoning behind early decisions.

Status: proposal for discussion, 2026-12-01. No code yet — this document is
meant to be argued with before anything is built.
Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).

## 1. In one paragraph

A **module** is a folder with a `fhirtone.module.ts`, a TypeScript interface
(the contract of a spec, e.g. `SofServer`), one or more **adapters** that
implement it, and ordinary `bun test` files. A **server** is one product (one
matrix column); for each module it supports, the config names the adapter that
talks to it. `fhirtone run` resolves modules (path / git / npm), probes each
server's CapabilityStatement once, then for every *module × server* cell
spawns `bun test` with a small SDK preload that builds the adapter and hands it
to the tests. Tests record results through the SDK into `results.ndjson`; the
runner merges cells into `run.json` + `results.ndjson`, from which a static
HTML matrix and a spec-coverage report are rendered. Without a config, a bare
`bun test` inside a module runs against the module's default adapter (the
reference implementation), so module authors never need the runner.

![components](docs/img/components.svg)

## 2. Vocabulary

| Term | Meaning |
|---|---|
| **Module** | Unit of tests for one spec (or one part of it). Has an id, a spec ref, an interface, adapters, tests, fixtures, a requirements source. |
| **Interface** | TypeScript type the tests are written against (`SofServer`, `TerminologyServer`, `FhirRest`). Transport-agnostic. |
| **Adapter** | Factory `(options, env) => Interface`. Kinds: `http`, in-process (reference lib), vendor. |
| **HttpProbe** | Narrow HTTP-level interface for protocol tests (status codes, headers, async polling). Only available when the server has a base URL. |
| **Server** | One product under test = one matrix column. Has a name, optional base URL, auth, isolation mode, and a map *module → adapter*. |
| **Cell** | One *module × server* pair; one `bun test` child process. |
| **Run** | A set of cells executed together; produces `run.json` + `results.ndjson`. |
| **Anchor** | Key of a normative statement (`exp-6`, `cap-1`) a test claims to check. |

## 3. File layout

### 3.1 The fhirtone repository

```
fhirtone/
  packages/
    sdk/                    # npm "fhirtone" — the ONLY thing modules import
      index.ts              # defineModule, defineAdapter, server(), it/describe re-exports, need()
      preload.ts            # bun --preload entry: reads FHIRTONE_CELL, builds adapter
      http-probe.ts         # HttpProbe implementation (fetch + auth + base URL)
      async-pattern.ts      # kickOff / poll / manifest helpers for FHIR async (202 → 303/200)
      capabilities.ts       # CapabilityStatement → Capabilities
      record.ts             # result sidecar writer (ndjson per cell)
      types.ts              # Module, Adapter, Capabilities, ResultLine, RunJson
    cli/                    # "fhirtone" binary
      main.ts               # run | coverage | matrix | lock | submit
      config.ts             # load + validate fhirtone.config.ts
      resolve.ts            # path | git | npm → local dir + pinned version
      cells.ts              # plan cells, spawn bun test, timeouts, concurrency
      merge.ts              # cell sidecars + junit → results.ndjson
      coverage.ts           # anchors × requirements source
    matrix/                 # static HTML renderer (pure functions: data → HTML string)
      render.ts
      assets/matrix.css
    server/                 # LATER (phase 3): hosted matrix on procs + Postgres + htmx
  schema/
    run.schema.json
    result-line.schema.json
  examples/
    fhirtone.config.ts
  docs/
    img/*.svg
```

### 3.2 A module (anywhere: IG repo, separate repo, npm package, local folder)

```
sql-on-fhir-tests/          # e.g. FHIR/sql-on-fhir.js/conformance  OR  sql-on-fhir/tests
  fhirtone.module.ts        # defineModule({ id, spec, interface adapters, requirements })
  interface.ts              # export interface SofServer { ... }
  adapters/
    http.ts                 # generic HTTP adapter ($viewdefinition-run, $sql-run, $sql-export)
    sof-js.ts               # in-process reference implementation (default adapter)
  fixtures/
    patients.ndjson
  tests/
    view-definitions.test.ts   # generator over ../../tests/*.json (144 shared cases)
    sql-run.test.ts
    sql-export.test.ts         # semantic: rows/files content
    sql-export.http.test.ts    # protocol: 202, Content-Location, Retry-After, 303, manifest
    sql-terminology.test.ts
  package.json              # devDependency "fhirtone"; "test": "bun test"
```

Convention: `*.http.test.ts` files use `HttpProbe` and are skipped as
`unsupported` on servers without a base URL. Everything else uses only the
module interface.

### 3.3 A run workspace (the vendor's or the matrix host's folder)

```
my-conformance/
  fhirtone.config.ts
  fhirtone.lock             # committed by the user: pinned module sources
  .fhirtone/                # gitignored
    modules/<id>@<sha>/     # git/npm checkouts
    runs/<runId>/
      run.json
      results.ndjson
      cells/<module>__<server>/{cell.json, sidecar.ndjson, junit.xml, stdout.log}
      matrix/index.html     # static export
```

## 4. Key interfaces (TypeScript)

### 4.1 SDK types

```ts
// packages/sdk/types.ts
export type Status = "pass" | "fail" | "skip" | "unsupported" | "error";

export interface Capabilities {
  /** operation codes from CapabilityStatement.rest.operation, e.g. "sql-run", "sql-export" */
  operations: Set<string>;
  /** resource types from rest.resource */
  resources: Set<string>;
  /** free-form flags: "reset", "tenant", "async", fhirVersion, ... */
  features: Set<string>;
  fhirVersion?: string;
}

export interface AdapterEnv {
  server: { name: string; baseUrl?: string };
  /** resolved auth headers; values never written to disk */
  auth(): Promise<Record<string, string>>;
  capabilities: Capabilities;
  isolation: "reset" | "tenant" | "shared";
  /** run-scoped prefix for ids/tags on shared servers, e.g. "ft-01JF3K" */
  runTag: string;
  log(msg: string): void;
}

export interface Adapter<I, O = unknown> {
  id: string;
  create(options: O, env: AdapterEnv): Promise<I & { close?(): Promise<void> }>;
  /** optional: override capabilities (in-process adapters have no CapabilityStatement) */
  capabilities?(options: O): Promise<Partial<Capabilities>>;
}

export interface ModuleDef<I> {
  id: string;                               // "sql-on-fhir"
  spec: { canonical: string; version: string };
  /** adapter used by a bare `bun test` in the module folder */
  defaultAdapter: string;
  adapters: Record<string, () => Promise<{ default: Adapter<I, any> }>>;
  /** normative statements for coverage */
  requirements?: { file: string } | { url: string };
  tests?: string[];                         // globs, default ["tests/**/*.test.ts"]
  timeouts?: { test?: number; cell?: number };
}

export function defineModule<I>(def: ModuleDef<I>): ModuleDef<I>;
export function defineAdapter<I, O>(a: Adapter<I, O>): Adapter<I, O>;
```

### 4.2 What a test file sees

```ts
// packages/sdk/index.ts (test-facing part)
/** The module interface for the current cell. Built once per process by the preload. */
export function server<I>(): Promise<I>;
/** HTTP probe; rejects with Unsupported if the server has no baseUrl */
export function http(): Promise<HttpProbe>;
export function caps(): Capabilities;

export interface TestMeta {
  anchors?: string[];        // ["exp-6", "cap-1"]
  needs?: string[];          // ["op:sql-export", "feature:reset", "http"]
  timeout?: number;
}
/** bun:test `it` with metadata; missing needs ⇒ recorded as "unsupported" and skipped */
export function it(title: string, meta: TestMeta, fn: () => unknown | Promise<unknown>): void;
export function it(title: string, fn: () => unknown | Promise<unknown>): void;
export { describe, expect, beforeAll, afterAll } from "bun:test";
```

### 4.3 First consumer: SQL on FHIR

```ts
// sql-on-fhir-tests/interface.ts
export interface SofServer {
  /** load resources; adapter chooses transaction / bulk import / in-memory */
  load(resources: FhirResource[]): Promise<void>;
  /** wipe state; only if isolation === "reset" */
  reset?(): Promise<void>;
  /** $viewdefinition-run (or in-process evaluate) */
  runView(view: ViewDefinition, opts?: { resources?: FhirResource[] }): Promise<Row[]>;
  /** $sql-run: returns rows in the requested format */
  sqlRun(library: SqlQueryLibrary, params?: SqlRunParams): Promise<SqlRunResult>;
  /** $sql-export, completed: the transport (sync/async) is the adapter's business */
  sqlExport(params: SqlExportParams): Promise<ExportResult>;  // { outputs: { name, rows }[] }
}

// protocol checks, separate and narrow
export interface HttpProbe {
  baseUrl: string;
  request(method: string, path: string, init?: { headers?: Record<string, string>; body?: unknown; redirect?: "manual" | "follow" }): Promise<Response>;
  /** FHIR async pattern: kick-off → poll Content-Location → 303/200 → manifest */
  asyncKickOff(path: string, body: unknown): Promise<AsyncJob>;
}
export interface AsyncJob {
  kickOff: Response;                       // 202 + Content-Location expected
  poll(opts?: { maxMs?: number }): Promise<{ statuses: number[]; final: Response }>;
  manifest(): Promise<Parameters>;
}
```

### 4.4 Example tests

```ts
// tests/view-definitions.test.ts — the 144 shared JSON cases, generated as it()
import { describe, it, server, expect } from "fhirtone";
import { Glob } from "bun";
import type { SofServer } from "../interface";

for (const file of new Glob("../tests/*.json").scanSync(import.meta.dir)) {
  const suite = await Bun.file(`${import.meta.dir}/${file}`).json();
  describe(suite.title, () => {
    for (const t of suite.tests) {
      it(t.title, { anchors: t.anchors, needs: t.expectError ? [] : ["op:viewdefinition-run"] }, async () => {
        const sof = await server<SofServer>();
        if (t.expectError) return expect(sof.runView(t.view, { resources: suite.resources })).rejects.toBeDefined();
        expect(await sof.runView(t.view, { resources: suite.resources })).toEqual(t.expect);
      });
    }
  });
}
```

```ts
// tests/sql-export.http.test.ts — protocol level
import { describe, it, http, expect } from "fhirtone";

describe("$sql-export async pattern", () => {
  it("kick-off returns 202 with Content-Location [exp-6]",
     { anchors: ["exp-6"], needs: ["http", "op:sql-export"] }, async () => {
    const job = await (await http()).asyncKickOff("/$sql-export", exportParams());
    expect(job.kickOff.status).toBe(202);
    expect(job.kickOff.headers.get("Content-Location")).toBeTruthy();
  });
});
```

## 5. Configuration example

```ts
// fhirtone.config.ts
import { defineConfig, env } from "fhirtone";

export default defineConfig({
  modules: {
    "sql-on-fhir": { git: "https://github.com/FHIR/sql-on-fhir.js", ref: "main", dir: "conformance" },
    "tx":          { npm: "@hl7/fhirtone-tx", version: "^1.2.0" },
    "my-ig":       { path: "../my-ig/tests" },
  },
  servers: {
    "sof-js": {                                  // in-process, no URL
      modules: { "sql-on-fhir": { adapter: "sof-js" } },
      isolation: "reset",
    },
    aidbox: {
      baseUrl: "https://aidbox.example.org/fhir",
      auth: { bearer: env("AIDBOX_TOKEN") },     // reference, never a literal
      isolation: "tenant",
      modules: {
        "sql-on-fhir": { adapter: "http" },
        "tx":          { adapter: "http", options: { txPath: "/tx" } },
      },
      capabilities: { add: ["feature:async"] },  // override what /metadata says
    },
    acme: {
      baseUrl: "https://fhir.acme.test",
      isolation: "shared",
      modules: {
        "sql-on-fhir": { adapter: { path: "../acme-adapter/sof.ts" }, options: { bulkLoad: true } },
      },
    },
  },
  // optional; default = every module each server lists
  matrix: { exclude: [{ server: "acme", module: "tx" }] },
  concurrency: 4,
});
```

`fhirtone.lock` (written by `fhirtone lock` / first run, committed by the user):

```json
{ "sql-on-fhir": { "git": "https://github.com/FHIR/sql-on-fhir.js", "sha": "9f2c1e7…", "dir": "conformance" },
  "tx":          { "npm": "@hl7/fhirtone-tx", "version": "1.2.3", "integrity": "sha512-…" },
  "my-ig":       { "path": "../my-ig/tests", "sha": "41ab0d2…", "dirty": true } }
```

## 6. Run flow

![run flow](docs/img/run-flow.svg)

1. **Load config**, apply CLI filters (`--server`, `--module`, `--grep`, `--anchor`).
2. **Resolve modules**: `path` → as is (record git sha + dirty if inside a repo);
   `git` → shallow fetch into `.fhirtone/modules/<id>@<sha>` (sha from lock
   unless `--update`); `npm` → `bun add` into the same cache. Run `bun install`
   in the module dir if it has a `package.json`.
3. **Probe servers once**: `GET [base]/metadata` → `Capabilities`; merge with
   adapter `capabilities()` and config overrides. A failing probe marks every
   cell of that server `error` (not `fail`) with the reason.
4. **Plan cells** = matrix selection. Write `cells/<m>__<s>/cell.json`
   (module dir, adapter ref, options, capabilities, isolation, runTag — no secrets;
   auth comes through env vars named in config).
5. **Spawn per cell** (bounded concurrency, cells of the same `shared`/`reset`
   server run sequentially):
   `bun test --preload fhirtone/preload --timeout <t> --reporter=junit --reporter-outfile junit.xml <test globs>`
   with `FHIRTONE_CELL=<cell.json>` and the auth env.
6. **Preload** reads the cell, imports the adapter, calls `create()`; `server()`
   resolves to that instance. SDK `it` checks `needs` against capabilities:
   missing ⇒ `it.skip` + sidecar line `unsupported` with the reason.
7. **Each SDK `it`** wraps the body: times it, catches the error, writes one
   sidecar line (status, anchors, message, bounded diff), rethrows so bun
   reports it normally.
8. **Merge**: sidecar is the primary source; `junit.xml` adds tests written
   with plain `bun:test` `it` (no anchors) and detects crashes (a test in junit
   but not in the sidecar ⇒ `error`). Cell exit code ≠ 0 with no results ⇒
   cell `error`.
9. **Render**: `run.json` + `results.ndjson` → `matrix/index.html` +
   `coverage.html`; exit code = 1 if any `fail`/`error` (configurable).

Bare `bun test` in a module folder (use case U1): no `FHIRTONE_CELL`, so the
SDK falls back to `defaultAdapter` and the module's `bunfig.toml`
`[test].preload = ["fhirtone/preload"]`. Results print to the console only.

## 7. Report format

`run.json` — one per run:

```json
{
  "schema": "https://fhirtone.dev/schema/run/v1",
  "runId": "01JF3K8Z…",
  "startedAt": "2026-12-01T18:02:11Z", "finishedAt": "2026-12-01T18:04:40Z",
  "fhirtone": "0.1.0", "bun": "1.4.5",
  "origin": { "kind": "self-reported", "by": "acme" },
  "modules": [{ "id": "sql-on-fhir", "spec": { "canonical": "http://sql-on-fhir.org/ig", "version": "2.1.0" },
                "source": { "git": "…/sql-on-fhir.js", "sha": "9f2c1e7", "dirty": false } }],
  "servers": [{ "name": "aidbox", "baseUrl": "https://aidbox.example.org/fhir",
                "software": { "name": "Aidbox", "version": "2412" },
                "capabilities": { "operations": ["sql-run","sql-export"], "fhirVersion": "4.0.1" } }],
  "cells": [{ "module": "sql-on-fhir", "server": "aidbox", "adapter": "http",
              "status": "done", "counts": { "pass": 180, "fail": 4, "unsupported": 9, "skip": 0, "error": 0 },
              "durationMs": 81234 }]
}
```

`results.ndjson` — one line per test × server:

```json
{"run":"01JF3K8Z…","module":"sql-on-fhir","server":"aidbox","test":"sql-export.http/$sql-export async pattern/kick-off returns 202 with Content-Location","file":"tests/sql-export.http.test.ts","line":5,"status":"fail","durationMs":412,"anchors":["exp-6"],"message":"expected 202, got 200","diff":"- 202\n+ 200"}
```

- **Test id** = `<file without .test.ts>/<describe path>/<title>` — stable
  across runs while titles don't change; used as the matrix row key.
- `diff` bounded to 4 KB; no request/response bodies by default
  (`--trace` stores them per cell, never in the published files).
- JUnit is an **export** (`fhirtone report --junit`), not the source of truth:
  it cannot carry anchors, `unsupported` vs `skip`, or module version.

**Matrix**: rows = tests grouped module → describe; columns = servers; cell
= status glyph with tooltip (message). Summary row per module and per anchor;
column header shows software version and module sha. Coverage page:
requirements source (SQL on FHIR: `Requirements-fromNarrative.json`, 97
statements: 42 SHALL, 31 SHOULD, 36 MAY... counts as of today) × anchors →
uncovered SHALL/SHOULD listed first; anchors that are not in the source fail
`fhirtone coverage`.

## 8. Fixtures and isolation

- Fixtures are module files (JSON / NDJSON) or code; tests call
  `sof.load(resources)`. The **adapter** decides how: in-process memory,
  `POST` transaction bundle, `$import`.
- Isolation is declared per server:
  - `reset` — adapter implements `reset()`; SDK calls it before each file.
    Cells of that server run sequentially.
  - `tenant` — adapter gets a fresh tenant/base per cell (Aidbox multibox,
    HAPI partitions); cells can run in parallel.
  - `shared` — adapter rewrites ids with `env.runTag` prefix and tags
    resources with `meta.tag = fhirtone|<runTag>`; views are filtered by tag
    where the interface allows; cleanup best-effort after the cell. Tests
    marked `needs: ["feature:reset"]` (e.g. "count all Patients") are
    `unsupported` here.
- ViewDefinition JSON cases carry their own resources: in-process adapters
  evaluate against them directly (no load); HTTP adapters load and then run
  with a tag/`_id` scope.

## 9. Prior art: fhir262 and what changes

[HealthSamurai/fhir262](https://github.com/HealthSamurai/fhir262) is the
closest predecessor. Its shape: jest + ts-jest; `interfaces/{rest,server}.ts`
with one `ServerConnection` that has `rest` and optional `sof`;
`impl/<name>/index.ts` per server (with `prepare/teardown` that start
containers through testcontainers); `tests/<module>/`; a custom jest reporter
writing `.results/<impl>.json`; a React-UMD page reading those files.

| | fhir262 | fhirtone |
|---|---|---|
| Runner | jest + ts-jest + config | `bun test` as is; runner only spawns it |
| Where tests live | inside the fhir262 repo | anywhere: IG repo, separate repo, npm, folder |
| Unit of tests | folder under `tests/` | **module** with its own interface, adapters, version |
| Server shape | one `ServerConnection` growing optional fields (`rest`, `sof?`, …) | one server = map *module → adapter*; each module owns its interface |
| Implementations | `impl/<name>` in the test repo | adapters ship with the module (generic) or with the vendor (specific) |
| Server lifecycle | testcontainers start/stop servers | out of scope; adapter gets a URL (in-process adapters are trivial) |
| Missing feature | test checks `if (!conn.sof)` | `needs` vs CapabilityStatement ⇒ `unsupported` status, visible in matrix |
| Results | `.results/<impl>.json`, per impl | `run.json` + `results.ndjson`, schema'd, module sha pinned |
| Spec traceability | none | anchors → coverage of SHALL/SHOULD |
| UI | React UMD | static HTML (no JS needed); later htmx on procs |

What we keep: the idea of an interface between tests and servers, and an
implementation per server. The scratch `interfaces/sof.ts` sketch shows the
problem: adding SQL on FHIR meant editing the central `ServerConnection` —
fhirtone removes that central type.

## 10. Open questions — proposed answers

### Q1. How the server reaches `bun test`

Options:
(a) env var + a `server.ts` in the module that builds the adapter itself;
(b) **runner-injected preload** (`--preload fhirtone/preload` + `FHIRTONE_CELL`);
(c) a custom runner on top of `bun:test` internals.

**Proposal: (b)**, with the module's `bunfig.toml` pointing at the same
preload so bare `bun test` works (falls back to `defaultAdapter`). (a) puts
adapter selection logic into every module; (c) fights bun (there is no public
reporter/runner API — we checked: only `junit` and `dots` reporters) and
breaks U1. Tests get the instance via `await server<I>()` — an import of a
function, not a global, so it is typed and mockable.

### Q2. A server implementing several modules

**Proposal: one server entry, per-module adapters** (`servers.aidbox.modules`).
Auth, base URL, isolation and the CapabilityStatement probe are per server and
shared; adapter and options are per module. One process per cell keeps
modules isolated (they may pin different SDK versions). Adapter-per-module as
separate "servers" would duplicate auth and split one product into several
matrix columns.

### Q3. Module resolution, versioning, pinning

`path` | `git + ref (+ dir)` | `npm + version`. `fhirtone.lock` pins sha /
exact version / integrity; `--update` refreshes. Every result line carries
module id; `run.json` carries the sha (+ dirty flag for local paths). Runs on
a dirty module are marked and **cannot be submitted** to a public matrix.

### Q4. Report, matrix, hosting, submissions

- Source of truth: `run.json` + `results.ndjson` with JSON Schemas; JUnit as export.
- Rendering: pure `render(data) → HTML` used by (1) `fhirtone matrix` static
  export (one folder, no JS required; embeddable in IG `input/pagecontent` or
  GitHub Pages — generated at build time, not committed, principle V) and
  (2) later a hosted matrix server.
- Hosted matrix (phase 3): **procs framework** (`~/hyper-procs` style: one
  function per file, `$route_*`, `$migration_*`, Postgres, SSE) + htmx. Why
  procs there and not in the runner: the runner must be a dependency-free CLI
  that a vendor runs on a laptop/CI without Postgres (R8). The host *does*
  need a DB (history, many vendors, submissions), live progress (SSE while a
  re-run is going) and small server-rendered pages — exactly what procs + htmx
  give with little code. The same `render` functions are reused.
- Submissions: `fhirtone submit` uploads `run.json` + `results.ndjson`;
  shown as *self-reported* until the host re-runs the same module sha against
  the vendor URL (then *verified*). Optional: submission as a PR to a
  `results/` repo — zero infrastructure for the first months.

### Q5. Fixtures and isolation

See §8: loading through the interface, per-server isolation mode
(`reset` / `tenant` / `shared`), `runTag` namespacing, `needs: ["feature:reset"]`
for tests that need a clean world.

### Q6. Where the SQL on FHIR module lives

Phase 1: in **`FHIR/sql-on-fhir.js`** (principle III), as
`conformance/` next to the existing `tests/*.json`, which the generator reads
in place. If the WG agrees to move tests into the IG repo, the folder moves to
`sql-on-fhir/tests/` and configs change `git` URL — no code changes (R4).

## 11. MVP plan

| Phase | Scope | Done when |
|---|---|---|
| **0. Agree** | this document; WG heads-up | Nikolai signs off Q1–Q6 |
| **1. SDK + one module, in-process** (≈1 wk) | `packages/sdk` (defineModule, preload, `it` with needs/anchors, sidecar); SQL on FHIR module in a branch of sql-on-fhir.js: interface, `sof-js` adapter, generator for the 144 JSON cases | `bun test` in the module runs all JSON cases against sof-js in seconds |
| **2. Runner + HTTP + matrix** (≈1–2 wk) | CLI `run` (path/git), capabilities probe, `http` adapter + HttpProbe + async helpers; port sof-js `sqlRun`, `sqlExport`, `sqlTerminology` jest tests to interface tests + `*.http.test.ts`; static matrix; coverage over `Requirements-fromNarrative.json` | matrix sof-js(in-proc) × sof-js(http) × one external server; uncovered SHALLs listed — **WG deliverable (27 Oct: $sql-run / $sql-export / terminology)** |
| **3. Hosted matrix** | procs + Postgres + htmx app: history, submissions, re-run, SSE progress | vendors submit; public page |
| **4. More modules** | terminology (fhir-tx-ecosystem test-cases), core REST, npm modules, lock `--update` | two modules against one server in one run |

## 12. Risks

- **bun test internals**: no reporter API; we rely on preload + our `it`
  wrapper + junit. If bun adds a reporter API, `merge.ts` simplifies.
- **Shared servers**: tag-based isolation can't cover every view
  (e.g. aggregate over all Patients) — those become `unsupported`, not flaky.
- **Spec anchors**: only 97 statements exist and some are coarse; coverage is
  as good as the statements list. Needs WG upkeep.
- **Module location politics**: solved by making location a config detail.
