# fhirtone

Conformance testing for FHIR servers, specs and IGs: **suites × servers → matrix**.

A suite is a set of tests written against a part of a spec (CRUD, search, transactions, SQL on FHIR, …).
A server is a small class that knows how to reach, start and clean one FHIR implementation.
`fhirtone run` executes every suite on every server, records every HTTP exchange, and shows the result
as a matrix grouped by spec section — so you can see which server deviates from which rule, and why.

![Specification coverage across servers](docs/report-ui/screenshots/prod-spec.png)

## Quick start

Requires [Bun](https://bun.sh) and Docker (for servers fhirtone starts itself).

```sh
bun install
bun src/cli.ts ls                                        # suites and servers
bun src/cli.ts run hello --server sof-js                 # smallest run, no Docker needed
bun src/cli.ts run fhir-crud fhir-transaction --server hapi,aidbox
bun src/cli.ts ui                                        # browse results at http://127.0.0.1:4790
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
| `sof-js` | SQL on FHIR reference implementation, in-process |

Measured results for all six servers, with each failure investigated, are in
[docs/server-runs.md](docs/server-runs.md). Example: in the transaction suite HAPI passes 16 of 18,
Aidbox 13, MS FHIR 13, Candle 9, Medplum 9; several servers do not roll back a failed transaction.

## Writing a suite

A suite is `suites/<id>/suite.ts`. Tests are plain async functions that get everything from `ctx`;
FHIR resources are plain JSON.

```ts
import { defineSuite } from "fhirtone";

export default defineSuite({
  title: "Hello",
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
- `features` are checked against the server's CapabilityStatement; a missing one makes the test
  **unsupported** with a reason, not a failure. `ctx.unsupported(why)` does the same at run time.
- Fixtures can be code or NDJSON files, from the suite folder or a git repo; fhirtone loads and cleans them.
- Outcomes: `pass`, `fail` (the server broke a rule), `error` (setup broke), `unsupported`, `skipped`.

`bun src/cli.ts plan <suite>` lists tests, features and fixtures without a server.
`bun src/cli.ts caps <suite> --against <server>` compares a suite's needs to a server's CapabilityStatement.
The full guide is [SKILL.md](SKILL.md) (short) and [docs/design.md](docs/design.md) (every feature by example).

## Adding a server

A server is a class in `servers/<id>/server.ts`:

```ts
import { FHIRServer, resolve, type StartOpts } from "fhirtone";

export default class MyServer extends FHIRServer {
  title = "My FHIR server";
  base = process.env.MY_URL ?? "";
  async start(o: StartOpts) { /* docker compose up, wait for /metadata */ }
  async stop() { /* docker compose down -v */ }
  fetch(input: RequestInfo | URL, init?: RequestInit) {
    return fetch(resolve(this.base, input), init);         // add auth here
  }
  // optional: import(files), truncate(type), reset() — faster than the REST API
}
```

See [docs/server.md](docs/server.md) for the interface and `servers/*/README.md` for each wrapper.

## Reports

Every run records, per test: outcome, the failing expectation, and each HTTP request and response
(credentials masked). Each result is tied to the suite's git sha and the server's name and version.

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

The repo root is an agent skill: [SKILL.md](SKILL.md) tells an agent (Claude Code, Codex) how to write
suites, wrap servers and read results. Symlink the repo into your agent's skills folder to use it.
