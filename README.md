# fhirtone

Conformance testing for FHIR servers, specs and IGs: **suites × servers → matrix**.

A suite is a set of tests written against a part of a spec (CRUD, search, transactions, SQL on FHIR, …).
A server is a small class that knows how to reach, start and clean one FHIR implementation.
`fhirtone run` executes the selected suites on the selected servers, records HTTP exchanges, and shows the result
as a matrix grouped by spec section — so you can see which server deviates from which rule, and why.

## Quick start

Requires [Bun](https://bun.sh) and Docker (for servers fhirtone starts itself).

```sh
bun install
bun src/cli.ts ls                                        # suites and servers
bun src/cli.ts run hello --server hapi                   # smallest suite, using Docker
bun src/cli.ts run fhir-crud fhir-transaction --server hapi,aidbox
bun src/cli.ts new suite my-suite --title "My suite"     # scaffold a suite package (docs/suite-package.md)
bun src/cli.ts new case my-suite crud                   # add cases/crud.ts
bun src/cli.ts ui                                        # browse results at http://127.0.0.1:4790
bun web/main.ts                                          # new UI (hyper-procs, htmx + Tailwind) at http://127.0.0.1:4791
bun src/cli.ts report latest --out report.html           # one self-contained HTML file to share
```

To test a server that is already running, set its URL instead of letting fhirtone start it:

```sh
HAPI_URL=http://localhost:18090/fhir AIDBOX_URL=http://localhost:18080/fhir \
  bun src/cli.ts run fhir-transaction --server hapi,aidbox
```

Only run write suites against disposable data: tests create, update and delete resources.

## What is inside

| Suite | Tests | What it checks |
|---|---:|---|
| `hello` | 1 | `/metadata` returns a CapabilityStatement — the smallest example |
| `fhir-crud` | 18 | R4 create / read / vread / update / delete / history |
| `fhir-search` | 28 | R4 search on Patient and Observation: strings, tokens, dates, paging, `_include` |
| `fhir-transaction` | 18 | R4 transaction and batch: processing order, `urn:uuid` references, conditional create/update/delete, rollback, per-entry batch results |
| `fixture-import` | 2 | loading linked test data with stable ids |
| `sql-on-fhir` | 188 | SQL on FHIR v2 ViewDefinitions and operations |
| `fhir262-*` | — | CRUD, search and `$validate` suites ported from an earlier test kit (bun:test format) |

| Server | How it runs |
|---|---|
| `aidbox` | Docker (needs `AIDBOX_LICENSE`) or `AIDBOX_URL` |
| `hapi` | HAPI FHIR JPA 8.8 on Postgres, Docker or `HAPI_URL` |
| `medplum` | Docker or `MEDPLUM_URL` |
| `msfhir` | Microsoft FHIR Server on SQL Server, Docker or `MSFHIR_URL` |
| `candle` | fhir-candle, Docker or `CANDLE_URL` |
| `sof-js` | SQL on FHIR reference implementation, local Bun subprocess (`SOFJS_DIR`) or `SOFJS_URL` |

Measured results for all six servers, with each failure investigated, are in
[docs/server-runs.md](docs/server-runs.md). Example: in the transaction suite HAPI passes 16 of 18,
Aidbox 13, MS FHIR 13, Candle 9, Medplum 9; several servers do not roll back a failed transaction.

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

## Writing a suite

A suite is `suites/<id>/suite.ts`. Tests are plain async functions that get everything from `ctx`;
FHIR resources are plain JSON.

```ts
import { defineSuite } from "fhirtone";

export default defineSuite({
  title: "FHIR R4 read",
  version: "1.0.0",
  spec: { canonical: "http://hl7.org/fhir/R4/http.html", version: "4.0.1" },
  fixtures: { patient: { resources: { pt: { resourceType: "Patient", active: true } } } },
  tests: {
    read: {
      title: "[3.1.0.2] read returns 200 and the same content",   // [anchor] links to the spec section
      features: ["interaction:Patient.read"],                      // not in CapabilityStatement → unsupported
      fixtures: ["patient"],                                       // data prepared once per server
      readOnly: true,
      test: async ctx => {
        const { pt } = ctx.fixtures.patient;
        ctx.match(await ctx.server.read("Patient", pt.id), {
          status: 200,
          body: { id: pt.id, meta: { versionId: ctx.is.Present } },
        });
      },
    },
  },
});
```

- `ctx.match` is a partial match that lists every mismatch at once (status, headers, body).
- An unmet required feature makes the test **unsupported**, not a failure. An undeclared optional flag
  lets it run with a note. `ctx.unsupported(why)` records a prerequisite discovered at run time.
- Fixtures can be code or NDJSON files, from the suite folder or a git repo; fhirtone loads and cleans them.
- Outcomes: `pass`, `fail` (the server broke a rule), `error` (setup broke), `unsupported`, `skip` (explicit bun:test skip; filtered native tests are omitted).

`bun src/cli.ts plan <suite>` lists tests, features and fixtures without a server.
`bun src/cli.ts caps <suite> --against <server>` compares a suite's needs to a server's CapabilityStatement.
See the [suite reference](docs/testsuite.md) for all fields and fixtures, the [matcher reference](docs/match.md)
for assertions, and the [design guide](docs/design.md) for longer examples.

## Adding a server

A server is a class in `servers/<id>/server.ts`:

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

The [server reference](docs/server.md) covers the contract, attach vs managed lifecycle, auth and a complete
walkthrough. See each adapter's README under [servers/](servers) for its configuration.

## Reports

Every run records test outcomes and available failure messages. Native tests retain up to 200 HTTP
exchanges each, including fixture calls (known credential headers masked). Each result is tied to the suite's git sha and the server's name and version.

- **UI** — `bun src/cli.ts ui`. Spec coverage across servers, a card per server (failures, unsupported
  features, history), and a page per test with its code and HTTP evidence. It can also start runs;
  keep it on loopback.
- **Static report** — `bun src/cli.ts report <run-id|latest> --out report.html`: one HTML file, works
  offline. Failure bodies are cut to 4 KB and known credentials masked, but clinical data is not
  removed — review before sharing.
- **Store** — `store` in `fhirtone.config.ts` or `--store`: `files` (default, `.fhirtone/reports/`),
  `sqlite:<file>`, `postgres://…`, or a list. `fhirtone copy --from … --to …` moves history.

## Suites and servers in other repos

Suites and servers can live in any git repo under `fhirtone/suites/<id>/` and `fhirtone/servers/<id>/`
(for example, next to an IG) and be added through `sources` in the config or a registry —
a git repo of small JSON entries, see [registry/README.md](registry/README.md).

## Repo layout

```
src/        runner, CLI, FHIRServer base class, matcher, stores, UI and reports
suites/     test suites
servers/    server wrappers (server.ts + docker-compose + README)
lib/        code shared by suites
registry/   registry entries for suites and servers
docs/       design, server interface, measured server runs, report UI
```

Develop: `bun test src` (unit tests) and `bun run typecheck`.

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
- “Add a case for batch entry order to fhir-transaction. Compare HAPI and Aidbox against the R4 rule.”
- “Check whether Patient family search is case-insensitive. Show the HTTP evidence from two servers.”

The agent reads `SKILL.md`, writes `suites/<id>/suite.ts` with stable ids, spec anchors and feature gates,
then runs `plan` and tests on at least two disposable servers. It checks differences against the spec and
recorded exchanges: fix a wrong test; report a server deviation without weakening the assertion.
Finish with `bun test src` and `bun run typecheck`.

**Without an agent:** start from [fhir-crud](suites/fhir-crud/suite.ts) and the [suite reference](docs/testsuite.md).
Run `bun src/cli.ts plan <id>`, then `bun src/cli.ts run <id> --server hapi,aidbox`. Inspect failures in
`bun src/cli.ts ui` and run the same two development checks.
