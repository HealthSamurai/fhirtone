# fhirtone

Conformance testing for FHIR servers, specs and IGs: **suites × servers → matrix**.

A suite is a package of related test cases for a spec (CRUD, search, transactions, SQL on FHIR, …).
A server is a small class that knows how to reach, start and clean one FHIR implementation.
`fhirtone run` executes the selected suites on the selected servers, records HTTP exchanges, and shows the result
as a matrix grouped by spec section — so you can see which server deviates from which rule, and why.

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

## Quick start

fhirtone takes suites and servers from *sources*: local folders or git repos. Point a config at this repo
to use its suites and servers:

```sh
echo 'export default { sources: ["git+https://github.com/HealthSamurai/fhirtone#main"] };' > fhirtone.config.ts
fhirtone plan smoke                                      # list tests, no server needed
fhirtone run smoke --server hapi                         # starts HAPI in Docker, runs, stops it
HAPI_URL=http://localhost:8080/fhir fhirtone run fhir-r4#crud --server hapi   # attach to a running HAPI
fhirtone run fhir-r4#crud,transaction --server hapi,aidbox
fhirtone ui                                              # browse results at http://127.0.0.1:4790
fhirtone report latest --out report.html                 # one self-contained HTML file to share
```

Without a config the current directory is the only source, so inside a clone everything is there.
To mix your own suites with these, list both: `sources: [".", "git+https://github.com/HealthSamurai/fhirtone#main"]`.
Only run write suites against disposable data: tests create, update and delete resources.

## How it works: suites, servers, runs

```mermaid
flowchart LR
  subgraph suites["Suites — what to check"]
    direction TB
    s1["suite package<br/>package.json + cases/"] --> c1["case<br/>cases/crud.ts"] --> t1["test<br/>crud/read"]
  end
  subgraph servers["Servers — what to check it on"]
    direction TB
    v1["server adapter<br/>servers/hapi/server.ts"] --> v2["start · stop · fetch<br/>import · truncate"]
  end
  suites --> run
  servers --> run
  run["Run<br/>fhirtone run"] --> cells["Cells<br/>suite × server"]
  cells --> results["Results per test<br/>pass · fail · unsupported · error<br/>+ HTTP exchanges"]
  results --> store[("Store<br/>files · SQLite · Postgres")]
  store --> ui["UI and HTML report<br/>matrix by spec section"]
```

- **Suite** — an npm-style package for one spec or IG: `package.json` (name, version, spec it tests) and
  `cases/`, one file per case, each with tests. Tests declare the server features they need, so a server that
  does not declare a feature gets *unsupported*, not *fail*.
- **Server** — a small class per FHIR implementation: how to start it (Docker) or attach to it (`<ID>_URL`),
  how to call it (auth), and optionally how to load and wipe data fast.
- **Run** — `fhirtone run <suites> --server <servers>` plans all tests first, then takes one server at a time:
  start it, read its CapabilityStatement, run every suite on it (a *cell*), stop it. Each result keeps the
  HTTP exchanges, the suite and adapter git SHA, and the server name and version.
- **Matrix** — results across runs are shown per suite × server, grouped by case and spec section, so you
  see which server breaks which rule and why.

Suites and servers can live in this repo or in any git repo (for example next to an IG); a run takes them
from `sources` in `fhirtone.config.ts` or from a [registry](registry/README.md).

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

Use `fhirtone new suite` to create the package and `fhirtone new case` to add its first case:

```sh
fhirtone new suite my-suite --title "My suite"
fhirtone new case my-suite basics
fhirtone plan my-suite#basics/metadata
```

`suites/my-suite/package.json` holds the npm name, version, description and keywords. Its `fhirtone` key holds the title, spec and case order. Each native `cases/<id>.ts` file exports a `defineCase` object with a title and tests. A case's optional `spec` string resolves against `fhirtone.spec.canonical`. For example:

```ts
// suites/my-suite/cases/basics.ts
import { defineCase } from "fhirtone";

export default defineCase({
  title: "Server metadata",
  tests: {
    metadata: {
      title: "returns a CapabilityStatement", readOnly: true,
      async test(ctx) {
        ctx.match(await ctx.server.fetch("metadata"), { status: 200, body: { resourceType: "CapabilityStatement" } });
      },
    },
  },
});
```

Use `fhirtone plan fhir-r4#search` for a whole case or `fhirtone run fhir-r4#crud/read --server hapi` for one test. Results roll up to one cell per suite × server. See the [package format](docs/suite-package.md), [native test and fixture reference](docs/testsuite.md) and [matcher reference](docs/match.md).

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

- **UI** — `fhirtone ui`. Spec coverage across servers, a card per server (failures, unsupported
  features, history), and a page per test with its code and HTTP evidence. It can also start runs;
  keep it on loopback.
- **Static report** — `fhirtone report <run-id|latest> --out report.html`: one HTML file, works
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
