# fhirtone

**A framework for writing FHIR conformance test suites — ideally one next to each Implementation Guide — and
running many independent suites against many FHIR servers.**

![fhirtone concepts: suites run against servers through TypeScript adapters; the result is a suite × server matrix](docs/concepts.svg)

- A **suite** is a small package that turns the rules of a spec or IG into tests. Each test points to the rule it
  checks (a link into the spec) and declares the server features it needs. Suites are independent: they live in
  this repo, next to an IG, or anywhere in git, and have their own versions.
- A **server** is a small class that knows how to start (Docker) or reach (`<ID>_URL`) one FHIR implementation.
- A **run** executes suites × servers and keeps every HTTP exchange, so the result is a matrix you can read rule by
  rule: which server breaks which rule, and the request and response that show it.

**Code first.** Suites, tests, fixtures and server adapters are plain TypeScript files in git — no web forms, no
database of test definitions. A suite is reviewed, versioned and published like any other package.

**Agent native.** fhirtone is built to be driven by coding agents as well as people: the repo root is an agent
skill ([SKILL.md](SKILL.md)), every command prints stable selectors you can paste into the next one, has `--json`
output and meaningful exit codes, and the evidence (each HTTP exchange, the rule link) is there to check a
failure without guessing. An agent can write a suite next to an IG, run it and explain the result.

For example, the R4 transaction case (`fhir-r4#transaction`, 18 tests) on six servers, from
[docs/server-runs.md](docs/server-runs.md#r4-transactions-and-batches):

| Server | Pass | Fail | Unsupported |
|---|---:|---:|---:|
| HAPI FHIR 8.8.0 | 16 | 2 | 0 |
| Aidbox | 13 | 5 | 0 |
| FHIR Server for Azure 5.3.6 | 13 | 4 | 1 |
| fhir-candle 0.2026.1124.1345 | 9 | 7 | 2 |
| Medplum 5.2.17 | 9 | 8 | 1 |
| sof-js (SQL on FHIR, no REST API) | 0 | 0 | 18 |

**Contents:** [1. Run tests](#1-run-tests) · [2. Write tests](#2-write-tests) · [3. Add a server](#3-add-a-server) ·
[What is inside](#what-is-inside) · [Install](#install) · [Architecture](#architecture) ·
[Use with coding agents](#use-with-coding-agents)

## 1. Run tests

Needs Docker and the `fhirtone` command — a single binary from
[Releases](https://github.com/HealthSamurai/fhirtone/releases) (other ways in [Install](#install)):

```sh
curl -L https://github.com/HealthSamurai/fhirtone/releases/download/v0.0.1-alpha.0/fhirtone-darwin-arm64.tar.gz | tar xz
sudo mv fhirtone /usr/local/bin/      # linux-x64, linux-arm64, darwin-x64 and windows-x64.exe are there too
```

1. **Take the suites and servers of this repo** (any git repo or folder works as a source):

   ```sh
   mkdir try-fhirtone && cd try-fhirtone
   echo 'export default { sources: ["git+https://github.com/HealthSamurai/fhirtone#main"] };' > fhirtone.config.ts
   fhirtone plan smoke                    # the tests, without any server
   ```

2. **Run a suite on a disposable server.** fhirtone starts HAPI in Docker, runs, and removes it:

   ```sh
   fhirtone run smoke --server hapi
   ```

3. **Add a second server** — the same tests, a second column:

   ```sh
   fhirtone run smoke fhir-r4#transaction --server hapi,candle
   ```

4. **Read the result:**

   ```sh
   fhirtone ui                            # matrix → server → test with its HTTP evidence, http://127.0.0.1:4790
   fhirtone report latest --out report.html   # one offline HTML file to share
   ```

> **Tests write data.** They create, update and delete resources (for example the `fhir-r4` fixtures truncate
> Patient, Encounter and Observation). Servers that fhirtone starts are thrown away after the run. To test a server
> that is already running, set its URL, but only for a server whose data you can lose:
>
> ```sh
> HAPI_URL=http://localhost:8080/fhir fhirtone run fhir-r4#crud --server hapi
> ```

### Read results

Every run records test outcomes and available failure messages. Native tests retain up to 200 HTTP
exchanges each, including fixture calls (known credential headers masked). Each result is tied to the suite's git sha and the server's name and version.

- **UI** — `fhirtone ui`. Spec coverage across servers, a card per server (failures, unsupported
  features, history), and a page per test with its code and HTTP evidence. It can also start runs;
  keep it on loopback.
- **Static report** — `fhirtone report <run-id|latest> --out report.html`: one HTML file, works
  offline. Failure bodies are cut to 4 KB and known credentials masked, but clinical data is not
  removed — review before sharing.
- **Results site** (`web/`, new matrix UI) — `bun web/main.ts` serves it live at
  http://127.0.0.1:4791 from the configured store; `bun run site` (`bun web/export.ts --out site`)
  writes the same pages as static files: matrix, every expanded suite and case, every
  suite × server page. Host the folder on any static server (GitHub Pages, S3); suite expansion
  loads fragments over http, so not from `file://`. Same privacy note as the static report.
- **Store** — `store` in `fhirtone.config.ts` or `--store`: `files` (default, `.fhirtone/reports/`),
  `sqlite:<file>`, `postgres://…`, or a list. `fhirtone copy --from … --to …` moves history.

From the command line: `fhirtone runs` (recent runs), `fhirtone results` (outcomes of the last run),
`fhirtone show <suite#test> --server <id>` (one test with its HTTP evidence; `--previous` compares with the run
before). To find tests first: `fhirtone suites [text | suite | suite#case]`.

## 2. Write tests

A suite is `package.json` (which spec or IG it tests) plus `cases/`, one file per case. Generate both, then edit:

```sh
fhirtone new suite my-ig --spec http://hl7.org/fhir/R4 --spec-version 4.0.1   # suites/my-ig/: package.json, cases/, README
fhirtone new case my-ig basics                                                # suites/my-ig/cases/basics.ts, listed in package.json
fhirtone plan my-ig                                                           # tests, features and fixtures — no server
fhirtone run my-ig --server hapi,candle
```

`suites/my-ig/package.json` holds the npm name, version, description and keywords. Its `fhirtone` key holds the title, spec and case order. Each native `cases/<id>.ts` file exports a `defineCase` object with a title and tests. A case's optional `spec` string resolves against `fhirtone.spec.canonical`. For example:

The new case has one read-only test and a commented example that writes data. Each test names the rule it checks
and the server features it needs:

```ts
// suites/my-ig/cases/basics.ts
import { defineCase } from "fhirtone";

export default defineCase({
  title: "Read",
  tests: {
    "read-missing": {
      title: "[3.1.0.2] read of an unknown id returns 404",
      spec: "http.html#read",                // resolved against fhirtone.spec.canonical in package.json
      features: ["interaction:Patient.read"], // not in the CapabilityStatement → unsupported, not fail
      readOnly: true,
      async test(ctx) {
        ctx.match(await ctx.server.read("Patient", crypto.randomUUID()), { status: 404 });
      },
    },
  },
});
```

**Test data.** Inside a test, `ctx.gen` builds resources: `ctx.gen.patient({ birthDate: "2000-01-01" })` returns a
Patient with a unique name; the fields you pass replace the defaults. `observation`, `encounter`, `organization`,
`practitioner`, `resource(type, fields)` and `transaction(resources)` work the same way — all of them with their
defaults: [docs/testsuite.md#generators](docs/testsuite.md#generators).

Use `fhirtone plan fhir-r4#search` for a whole case or `fhirtone run fhir-r4#crud/read --server hapi` for one test. Results roll up to one cell per suite × server. See the [package format](docs/suite-package.md), [native test and fixture reference](docs/testsuite.md) and [matcher reference](docs/match.md).

Suites outside this repo are listed in `sources` (`[".", "git+https://…"]`), installed as npm packages or found
through a [registry](registry/README.md) — see [Suites and servers in other repos](#suites-and-servers-in-other-repos).

## 3. Add a server

A server is `servers/<id>/server.ts`, a class with `start`, `stop` and `fetch` (plus optional fast `import` and
`truncate`). Generate an adapter that attaches to a running server, then check it:

```sh
fhirtone new server my-fhir --title "My FHIR"     # servers/my-fhir/server.ts + README, base from MY_FHIR_URL
export MY_FHIR_URL=http://localhost:8080/fhir
fhirtone caps --against my-fhir                   # what its CapabilityStatement supports
fhirtone repl --server my-fhir 'metadata Patient' 'search Patient'
fhirtone run smoke --server my-fhir
```

The class looks like this; to make it **managed** (fhirtone starts and removes it), start Docker Compose in
`start` on the given port:

```ts
import { FHIRServer, resolve, type StartOpts } from "fhirtone";

export default class MyServer extends FHIRServer {
  title = "My FHIR server";
  base = process.env.MY_URL ?? "";
  async start(o: StartOpts) { /* if no MY_URL: start Compose on o.port and set this.base */ }
  async stop() { /* down -v only if this adapter started Compose */ }
  fetch(input: RequestInfo | URL, init?: RequestInit) {
    return fetch(resolve(this.base, input), init);         // add auth here
  }
  // Optional: override import(files) or truncate(types?) for faster setup.
}
```

The [server reference](docs/server.md) covers the contract, attach vs managed lifecycle, auth, a complete
walkthrough and an offline check with a mock server. See each adapter's README under [servers/](servers).

## What is inside

| Suite | Cases | What it checks |
|---|---|---|
| `smoke` | `hello`, `import` | CapabilityStatement response and importing linked resources with stable ids |
| `fhir-r4` | `crud`, `search`, `transaction` | R4 resource interactions and history, Patient and Observation search, transaction and batch rules |
| `sql-on-fhir` | `api`, `engine` | SQL on FHIR v2 operations and ViewDefinition evaluation |
| `fhir262` | `crud`, `search-basic`, `search-intervals`, `validation-*` | R4 CRUD, search and `$validate` tests ported from fhir262 (bun:test) |

| Server | How it runs |
|---|---|
| `aidbox` | Docker (needs `AIDBOX_LICENSE`) or `AIDBOX_URL` |
| `hapi` | HAPI FHIR JPA 8.8 on Postgres, Docker or `HAPI_URL` |
| `medplum` | Docker or `MEDPLUM_URL` |
| `msfhir` | Microsoft FHIR Server on SQL Server, Docker or `MSFHIR_URL` |
| `candle` | fhir-candle, Docker or `CANDLE_URL` |
| `sof-js` | SQL on FHIR reference implementation, local Bun subprocess (`SOFJS_DIR`) or `SOFJS_URL` |

Measured results for all six servers, with each failure investigated, are in
[docs/server-runs.md](docs/server-runs.md). Example: in the R4 transaction case HAPI passes 16 of 18,
Aidbox 13, MS FHIR 13, Candle 9, Medplum 9; several servers do not roll back a failed transaction.

## Install

**Binary** — one file, no Bun or Node needed. From [Releases](https://github.com/HealthSamurai/fhirtone/releases)
(`darwin-arm64`, `darwin-x64`, `linux-x64`, `linux-arm64`, `windows-x64.exe`):

```sh
V=v0.0.1-alpha.0
curl -L https://github.com/HealthSamurai/fhirtone/releases/download/$V/fhirtone-darwin-arm64.tar.gz | tar xz
sudo mv fhirtone /usr/local/bin/        # or anywhere on PATH
fhirtone --help
```

**npm** — needs [Bun](https://bun.sh) ≥ 1.3, which runs the TypeScript sources directly:

```sh
bun add -g fhirtone@next     # global `fhirtone` command (~/.bun/bin must be on PATH)
bun add -d fhirtone@next     # or per project: bunx fhirtone …, and suites can import "fhirtone"
```

**From source**:

```sh
git clone https://github.com/HealthSamurai/fhirtone && cd fhirtone
bun install && bun link      # puts `fhirtone` on PATH, pointing at this checkout
bun run build                # optional: dist/fhirtone, a binary for this machine
```

Servers that fhirtone starts itself need Docker. To test a server that is already running, set its URL
(`HAPI_URL`, `AIDBOX_URL`, …) instead.

## Architecture

A run plans the selected tests **once, before any server starts**. Then it takes one server at a time.
Each suite × server pair is a *cell*: the runner checks each test's requirements against that server's
CapabilityStatement, prepares the fixtures the test needs, and runs its checks with a recorded HTTP client.

```mermaid
flowchart TD
  config[Config: sources and optional registry] --> load[Resolve sources and load suites and adapters]
  load --> plan[Plan selected tests]
  plan --> start[Start or attach to each server]
  start --> caps[Wait for readiness and read CapabilityStatement]
  caps --> gate[For each cell: check features]
  gate -->|supported or undeclared optional flag| fixtures[Prepare requested fixtures: import, create, setup]
  fixtures --> tests[Run tests with ctx and record exchanges]
  gate -->|unmet requirement| result[Record outcome]
  tests --> result
  result --> store[Store versioned cells and results: files, SQLite, Postgres]
  store --> ui[Live UI]
  store --> html[Static HTML report]
```

A cell records the suite version, suite and adapter source SHAs when available, tested spec version, server software
name/version and FHIR version. This lets the UI compare the latest result for each pair without treating
cells from different runs as one run.

| Modules (under `src/`) | Responsibility |
|---|---|
| `cli.ts`, `registry.ts`, `sources.ts` | Read configuration, resolve local/git sources and registry entries, discover suites and servers. |
| `run.ts`, `class-server.ts` | Plan tests, drive the matrix and server lifecycle, persist progress and results. |
| `frameworks/native.ts`, `caps.ts` | Check features, prepare fixtures, run native tests, classify results and clean up. |
| `server.ts`, `http.ts` | FHIR interaction methods and fetch recording with bounded bodies and masked credential headers. |
| `store/`, `ui/` | Store runs and cells; project them into UI pages and standalone HTML reports. |

## Suites and servers in other repos

Suites and servers can live in any git repo under `fhirtone/suites/<id>/` and `fhirtone/servers/<id>/`
(for example, next to an IG) and be added through `sources` in the config or a registry —
a git repo of small JSON entries, see [registry/README.md](registry/README.md).

### Suites as npm packages

A suite package can be installed with npm (or `bun add`) like any dependency. Every **direct** dependency in your
`package.json` whose own `package.json` has a `fhirtone` key is a suite. Its id is the package name without the
scope, and `run` / `plan` accept either name. fhirtone never downloads anything during a run: it reads what is
already in `node_modules`.

No config and no `sources` are needed — a server can be a folder in the same project. For example, a minimal
adapter for a FHIR server you already run:

```ts
// servers/local/server.ts
import { FHIRServer, resolve } from "fhirtone";

export default class Local extends FHIRServer {
  title = "My local server";
  base = process.env.LOCAL_URL ?? "";
  fetch(input: RequestInfo | URL, init?: RequestInit) {
    return fetch(resolve(this.base, input), init);
  }
}
```

```sh
npm install fhirtone <suite-package>       # e.g. a scoped package: @acme/my-ig-tests
export LOCAL_URL=http://localhost:8080/fhir  # a disposable server: the tests write and delete data
npx fhirtone plan my-ig-tests                # short name
npx fhirtone run @acme/my-ig-tests --server local   # or the full package name; "#case" works with both
```

The suite packages in this repo (`suites/*`, e.g. `@fhirtone/smoke`) have the same format; they are not
published to npm yet — `npm pack` one and install the `.tgz` to try this path. Suite ids must be unique across
`sources`, local `suites/` and installed packages: two suites with one id stop the run with both locations in the
message. A dependency declared in `package.json` but not installed is named in the "no suite" error.

## Repo layout

```
src/        runner, CLI, FHIRServer base class, matcher, stores, UI and reports
suites/     suite packages (package.json + cases/)
servers/    server wrappers (server.ts + docker-compose + README)
lib/        code shared by suites
registry/   registry entries for suites and servers
docs/       design, server interface, measured server runs, report UI
```

Develop: `bun test src` (unit tests) and `bun run typecheck`.

Build: `bun run build` compiles one executable, `dist/fhirtone` (~90 MB, Bun inside); `bun run build:all` adds
`dist/fhirtone-<os>-<arch>`. The binary needs no `node_modules`: suite and server code still
`import … from "fhirtone"` and the binary resolves it; bun:test suites run because the binary acts as Bun.
Release: push a tag `v<version>` — [.github/workflows/release.yml](.github/workflows/release.yml) builds the
binaries and attaches them to a GitHub release (tags with `-` are pre-releases).

## Use with coding agents

The repo root is an agent skill for Claude Code and Codex. Its entry point is [SKILL.md](SKILL.md).

### Adding tests with the agent skill

From the cloned repo, install the skill for the agent you use (one-time setup):

```sh
mkdir -p ~/.claude/skills && ln -s "$PWD" ~/.claude/skills/fhirtone   # Claude Code
# or:
mkdir -p ~/.codex/skills && ln -s "$PWD" ~/.codex/skills/fhirtone    # Codex
```

Open the repo with the agent and give it a spec question and a target, for example:

- “Write a fhirtone suite for FHIR R4 conditional update. Cover zero, one and multiple matches.”
- “Add a batch entry order test to the transaction case in fhir-r4. Compare HAPI and Aidbox against the R4 rule.”
- “Check whether Patient family search is case-insensitive. Show the HTTP evidence from two servers.”

The agent reads `SKILL.md`, writes `suites/<id>/cases/<case>.ts` with stable ids, spec anchors and feature gates,
then runs `plan` and tests on at least two disposable servers. It checks differences against the spec and
recorded exchanges: fix a wrong test; report a server deviation without weakening the assertion.
Finish with `bun test src` and `bun run typecheck`.

**Without an agent:** start from [the R4 CRUD case](suites/fhir-r4/cases/crud.ts) and the [suite reference](docs/testsuite.md).
Run `fhirtone plan <id>`, then `fhirtone run <id> --server hapi,aidbox`. Inspect failures in
`fhirtone ui` and run the same two development checks.
