# fhirtone — architecture proposal

Status: proposal for discussion, 2026-12-01. No code yet — agree on this first.
Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).

## 1. The idea in one paragraph

A **module** is a folder of ordinary `bun test` files plus one
`fhirtone.module.ts` that names the interface the tests need (e.g. `SofServer`)
and the adapters that can provide it. A **server** in the config is one product
(one matrix column) and says, per module, which adapter to use. The **runner**
resolves modules (path / git / npm), probes each server's CapabilityStatement,
and for every cell *module × server* spawns `bun test` with a small SDK
preload that hands the tests a connected interface. Bun's own JUnit reporter
plus a tiny SDK sidecar give `results.ndjson`; a static generator turns it into
the matrix and the spec-coverage page.

![components](docs/img/components.svg)

## 2. Concepts

| Concept | What it is | Where it lives |
|---|---|---|
| Module | id, spec canonical+version, interface, adapters, tests, fixtures, requirements source | IG repo, separate repo, npm package, local folder |
| Interface | TypeScript type of the spec contract (`SofServer`, `TerminologyServer`, `HttpProbe`) | in the module (or a shared module it depends on) |
| Adapter | `connect(opts) → Interface`; kinds: `http`, in-process, vendor | in the module, or in the vendor's repo |
| Server | named product/column: base URL, auth ref, isolation mode, per-module adapter + options | `fhirtone.config.ts` |
| Cell | one module × one server = one `bun test` process | runtime only |
| Run | all cells of one `fhirtone run` | `.fhirtone/runs/<runId>/` |
| Anchor | id of a normative statement, e.g. `exp-6` | test title `[exp-6]` |

## 3. File layout

### fhirtone itself (this repo)

```
fhirtone/
  packages/
    sdk/                 # "fhirtone" npm package — the ONLY thing modules import
      index.ts           # defineModule, connect, requires, anchors, HttpProbe types
      preload.ts         # bun --preload entry: reads FHIRTONE_CELL, connects adapter
      http-probe.ts      # narrow HTTP interface + async-job helper (202/poll/303)
      fhir-assert.ts     # expect helpers: OperationOutcome, Parameters, rows equal (canonicalized)
    cli/
      main.ts            # fhirtone run | coverage | matrix | lock | validate
      resolve.ts         # path / git / npm → local dir + pinned version
      caps.ts            # CapabilityStatement → Capabilities
      cell.ts            # spawn bun test for one module × server
      junit.ts           # JUnit XML + sidecar → results.ndjson
    report/
      schema/            # run.schema.json, result.schema.json
      matrix.ts          # results → static HTML (+ data.json)
      coverage.ts        # Requirements statements × anchors
  examples/sof/fhirtone.config.ts
  docs/img/*.svg
```

### A module (e.g. SQL on FHIR, today inside FHIR/sql-on-fhir.js)

```
sql-on-fhir.js/
  fhirtone.module.ts        # defineModule({...})
  fhirtone/
    interface.ts            # SofServer
    adapters/
      sof-js.ts             # in-process: imports ../sof-js/src
      http.ts               # generic SQL-on-FHIR over REST
    tests/
      views.test.ts         # loops over ../tests/*.json → it()
      sql-run.test.ts       # semantic $sql-run
      sql-export.test.ts    # semantic $sql-export (via SofServer.export)
      protocol/
        sql-export-async.test.ts  # HttpProbe: 202, Content-Location, polling
      terminology.test.ts
  tests/*.json              # existing shared ViewDefinition cases, unchanged
```

Moving the module into the IG repo (`sql-on-fhir/tests/…`) changes only
`requirements` path and the config entry — tests are unchanged.

## 4. Key interfaces (TypeScript)

### 4.1 SDK — module definition

```ts
// packages/sdk/index.ts
export interface ModuleDef<I> {
  id: string;                          // "sql-on-fhir"
  spec: { canonical: string; version: string };
  tests: string[];                     // globs relative to module root
  adapters: Record<string, AdapterRef<I>>; // "sof-js": "./fhirtone/adapters/sof-js.ts"
  requirements?: RequirementsSource;   // where anchors come from
  timeoutMs?: number;
}
export type AdapterRef<I> = string;    // path to a file whose default export is Adapter<I>

export interface Adapter<I, O = unknown> {
  connect(ctx: AdapterContext<O>): Promise<I & { close?(): Promise<void> }>;
}
export interface AdapterContext<O> {
  server: { name: string; baseUrl?: string; isolation: Isolation };
  options: O;                          // per-server adapter options from config
  auth?: () => Promise<Record<string, string>>; // headers; values resolved from env, never logged
  runId: string;                       // for namespacing data on shared servers
  log(msg: string): void;
}
export type Isolation = "reset" | "tenant" | "shared";

export type RequirementsSource =
  | { kind: "fhir-requirements"; path: string }   // Requirements resource JSON (SQL on FHIR fromNarrative)
  | { kind: "markdown-spans"; glob: string };     // <span class="fhir-conformance" id="...">

export function defineModule<I>(def: ModuleDef<I>): ModuleDef<I>;
```

### 4.2 SDK — what a test file uses

```ts
// Returns the interface for the current cell. Cached per process.
export function connect<I>(): Promise<I>;
// Capability gate: unsupported ⇒ recorded as "unsupported", not fail.
export function requires(...caps: Cap[]): { it: typeof it; describe: typeof describe };
export type Cap = string; // "op:sql-run", "op:sql-export", "format:csv", "isolation:reset", "http"
export function caps(): Capabilities;

export interface Capabilities {
  fhirVersion?: string;
  operations: Set<string>;      // from rest.operation[].name (+ definition canonical)
  resources: Map<string, Set<string>>; // type → interactions
  formats: Set<string>;
  extra: Set<string>;           // config overrides, isolation:*, http
}
```

### 4.3 SQL on FHIR module interface

```ts
// sql-on-fhir.js/fhirtone/interface.ts
export interface SofServer {
  /** Remove all data this run loaded (reset/tenant) or best-effort cleanup (shared). */
  reset(): Promise<void>;
  /** Make these resources visible to subsequent run/export calls. */
  load(resources: FhirResource[]): Promise<void>;
  /** Evaluate a ViewDefinition over loaded data, rows as JSON objects. */
  evaluate(view: ViewDefinition): Promise<Row[]>;
  /** $sql-run — semantic result, transport hidden. */
  sqlRun(req: SqlRunRequest): Promise<SqlRunResult>;
  /** $sql-export — kicks off, waits, downloads; transport hidden. */
  sqlExport(req: SqlExportRequest): Promise<SqlExportResult>;
}
export type SqlRunResult =
  | { ok: true; format: string; rows?: Row[]; text?: string }
  | { ok: false; status: number; outcome: OperationOutcome };
```

### 4.4 Protocol interface (HTTP only)

```ts
// packages/sdk/http-probe.ts — used only by tests under requires("http")
export interface HttpProbe {
  baseUrl: string;
  request(method: string, path: string, init?: { headers?: HeadersInit; body?: unknown }): Promise<Response>;
  /** Drives the FHIR async pattern and records every step for assertions. */
  asyncJob(kickoff: Response, opts?: { maxWaitMs?: number }): Promise<AsyncTrace>;
}
export interface AsyncTrace {
  kickoff: { status: number; contentLocation?: string };
  polls: { status: number; retryAfter?: string; xProgress?: string }[];
  final: { status: number; location?: string; body: unknown }; // 303 → manifest, or 200
}
```

### 4.5 A test, as written

```ts
import { describe, it, expect } from "bun:test";
import { connect, requires } from "fhirtone";
import type { SofServer } from "../interface";
import cases from "../../tests/basic.json";

const sof = await connect<SofServer>();

describe(cases.title, () => {
  beforeAll(() => sof.reset().then(() => sof.load(cases.resources)));
  for (const t of cases.tests)
    it(t.title, async () => expect(canon(await sof.evaluate(t.view))).toEqual(canon(t.expect)));
});

requires("op:sql-export").describe("$sql-export", () => {
  it("[exp-6] defaults to ndjson when _format is omitted", async () => {
    const r = await sof.sqlExport({ subjects: [{ ref: "ViewDefinition/pd" }] });
    expect(r.outputs.every(o => o.format === "ndjson")).toBe(true);
  });
});
```

## 5. Config example

```ts
// fhirtone.config.ts
import { defineConfig, env } from "fhirtone";

export default defineConfig({
  modules: {
    "sql-on-fhir": { git: "https://github.com/FHIR/sql-on-fhir.js", ref: "main" },
    "terminology": { npm: "@hl7/fhirtone-tx", version: "^1.2.0" },
    "my-ig":       { path: "../my-ig/tests" },
  },
  servers: {
    "sof-js": {
      isolation: "reset",
      modules: { "sql-on-fhir": { adapter: "sof-js" } },
    },
    aidbox: {
      baseUrl: "https://aidbox.example.org/fhir",
      auth: { bearer: env("AIDBOX_TOKEN") },
      isolation: "tenant",
      modules: {
        "sql-on-fhir": { adapter: "http", options: { exportPollMs: 500 } },
        "terminology": { adapter: "http" },
      },
      caps: { add: ["format:parquet"], remove: [] },
    },
    acme: {
      baseUrl: "https://fhir.acme.test",
      isolation: "shared",
      modules: { "sql-on-fhir": { adapter: "acme-bulk", from: { path: "../acme-adapter" } } },
    },
  },
});
```

`fhirtone lock` writes `fhirtone.lock`:
`{ "sql-on-fhir": { "git": "...", "sha": "cbe99cc…" }, "terminology": { "npm": "...", "version": "1.2.3", "integrity": "sha512-…" } }`.

## 6. Run flow

![run flow](docs/img/run-flow.svg)

1. Load config + lock; resolve modules into `~/.cache/fhirtone/<sha>` (git
   shallow clone / `bun add` into cache / path as is with `git rev-parse` +
   dirty flag).
2. For every server with a `baseUrl`: `GET /metadata` once → `Capabilities`,
   merged with `caps` overrides; in-process servers report caps from the adapter.
3. For every cell, write `cell.json` (module root, adapter path, options,
   server, caps, runId, sidecar path) and spawn
   `bun test --preload fhirtone/preload --reporter=junit --reporter-outfile=<cell>.xml <module test globs>`
   with `FHIRTONE_CELL=<cell.json>` and the auth env vars only.
4. The preload connects the adapter once per process; `connect()` returns it.
   `requires()` turns into `it.skip`/`describe.skip` and writes
   `{test, reason:"unsupported", missing:["op:sql-export"]}` to the sidecar.
5. After the process exits: JUnit XML + sidecar → `results.ndjson` lines;
   anchors parsed from titles (`/\[([a-z]+-\d+)\]/g`).
6. Cells run in parallel across servers, sequentially per server by default
   (`--parallel-per-server N` for `tenant` isolation).
7. `fhirtone matrix` renders `.fhirtone/runs/<id>/` (or many runs) to static HTML.

Without fhirtone: plain `bun test` in the module root also works — the
module's `bunfig.toml` preloads the SDK, and with no `FHIRTONE_CELL` the SDK
uses the module's default adapter (the in-process reference) — use case U1.

## 7. Report format

`run.json`:

```json
{
  "fhirtone": "0.1.0", "runId": "2026-12-01T18-03-11Z-7f3a",
  "startedAt": "…", "finishedAt": "…", "host": "ci", "selfReported": true,
  "modules": [{ "id": "sql-on-fhir", "spec": "http://hl7.org/fhir/uv/sql-on-fhir|2.1.0",
                "source": { "git": "https://github.com/FHIR/sql-on-fhir.js", "sha": "cbe99cc", "dirty": false } }],
  "servers": [{ "name": "aidbox", "software": { "name": "Aidbox", "version": "2512" },
                "fhirVersion": "4.0.1", "caps": ["op:sql-run", "op:sql-export", "format:csv"] }]
}
```

`results.ndjson` (one line per test × server):

```json
{"module":"sql-on-fhir","server":"aidbox","id":"sql-export.test.ts > $sql-export > defaults to ndjson…","title":"[exp-6] defaults to ndjson when _format is omitted","anchors":["exp-6"],"status":"fail","ms":412,"message":"expected ndjson, got csv","diff":"…(≤4 KB)"}
```

Status: `pass | fail | skip | unsupported | error` (`error` = adapter/connect
failure or crash: the whole cell is marked, not each test). The test `id` is
stable across runs and servers — that is the matrix row key. JUnit XML is kept
as-is for CI.

## 8. Matrix and coverage

- **Static first.** `fhirtone matrix --out site/` writes `index.html` +
  `data.json`: rows grouped module → file → describe, columns = servers,
  cells colored by status, click → message/diff. Plain HTML + a little vanilla
  JS for filtering; no React, no build step. The IG build can copy `site/`
  into `output/` (generated, not committed — principle V).
- **Coverage page**: rows = statements from `Requirements/fromNarrative`
  (97 for SQL on FHIR today: cap, com, exp, run, sqlquery, sqlview, viewdef),
  columns = number of tests + per-server status. Uncovered SHALLs on top.
  Unknown anchors fail `fhirtone validate`.
- **Served matrix later** (phase 3): a hyper-procs app (`src/matrix/*`,
  `$route_*`, Postgres for run history, SSE for live runs, htmx pages) that
  imports the same `results.ndjson`. Justification: history, vendor uploads and
  live progress need a server + DB, and procs gives that with one-function-per-
  file and no framework weight. The runner and SDK never depend on it.
- **Vendor submissions**: vendor runs `fhirtone run` and opens a PR (or uploads)
  with `run.json` + `results.ndjson`. Shown as *self-reported* with module sha;
  results for a sha other than the current pinned one are shown as *stale*.
  Optional later: the host re-runs against the vendor URL → *verified*.

## 9. Fixtures and isolation

- Fixtures are data the module owns (JSON/NDJSON or code). Tests call
  `sof.load()`; the adapter decides how (in-memory, transaction Bundle,
  `$import`).
- `reset`: adapter wipes state; `beforeAll` per describe does reset+load.
- `tenant`: adapter options build a per-cell base URL/tenant.
- `shared`: SDK gives `runId`; adapters rewrite ids with a prefix (`ft-<runId>-pt1`)
  and tag resources (`meta.tag = fhirtone|<runId>`); views are evaluated with a
  tag filter where the interface allows. Tests that need an empty server use
  `requires("isolation:reset")`.

## 10. Answers to the open questions

1. **How the server reaches bun test** → runner spawns `bun test --preload`
   with `FHIRTONE_CELL`; tests call `await connect<I>()`. Not a custom runner:
   we keep bun's discovery, filters, watch and JUnit. Env-only `server.ts` per
   module is rejected because every module would reimplement adapter loading.
2. **Server with several modules** → one server entry (= one column, one
   CapabilityStatement, one auth), per-module adapter inside it. An adapter is
   per module because each module has its own interface.
3. **Module resolution** → `path | git+ref | npm+range`, pinned in
   `fhirtone.lock` (sha / version+integrity); every result carries the source.
   Dirty local paths are flagged and cannot be submitted.
4. **Reports** → `run.json` + `results.ndjson` is the truth, JUnit is an
   export; static matrix first, procs/htmx service later; public matrix =
   repo of submissions + static site, hosting decided with the WG.
5. **Fixtures/isolation** → loaded through the module interface; isolation
   declared per server (`reset | tenant | shared`) and usable as a capability.

## 11. What fhirtone does differently from fhir262

| fhir262 | fhirtone |
|---|---|
| one repo holds all tests, interfaces and impls | modules live anywhere; the runner composes them |
| jest + ts-jest, globalSetup, custom reporter `.cjs` | bun test as is; preload + JUnit; no transpile config |
| one generic `Rest` interface for everything | an interface per spec (`SofServer`), plus a separate narrow `HttpProbe` |
| impl = `impl/<name>/index.ts` inside the suite | adapter belongs to the module or vendor; server = config entry |
| testcontainers starts servers (Docker required) | servers are URLs or in-process libs; lifecycle is out of scope |
| run once per impl via `FHIR262_IMPL_PATH` | matrix of module × server in one command |
| no capability model: missing feature = failure | caps from CapabilityStatement ⇒ `unsupported` |
| no link to spec text | anchors ⇒ coverage of normative statements |
| React UMD UI over merged JSON | static HTML, later htmx on procs |
| results not pinned to suite version | module sha / version in every result |

## 12. MVP plan

| Phase | Scope | Done when |
|---|---|---|
| 0. Agree | this document reviewed with Nikolai | open questions closed |
| 1. SDK + runner | `connect`, `requires`, preload, `fhirtone run` for `path` modules, results.ndjson | sof-js in-process + one http server produce a matrix file |
| 2. SQL on FHIR module | `SofServer`, adapters `sof-js` + `http`, ViewDefinition JSON cases via loop, `$sql-run`, `$sql-export` (semantic + protocol), terminology | the 27 Oct WG promise: API tests for #366 run against sof-js and one vendor |
| 3. Coverage + static matrix | Requirements reader, anchors, `fhirtone matrix`, IG embed | uncovered SHALLs listed for SQL on FHIR |
| 4. Sources + lock | git / npm resolution, `fhirtone.lock` | config with a git module reproduces a run |
| 5. Served matrix | procs app: history, submissions, live SSE | vendors upload results |

Risks: Bun JUnit output shape may change (pin Bun version, sidecar holds what
we need); `$sql-export` timeouts on slow servers (per-server timeout override);
WG decision on where tests live (both layouts supported from day one).
