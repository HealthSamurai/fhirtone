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

**Agent native.** fhirtone is built to be driven by coding agents as well as people: it ships an agent skill
(`npx skills add HealthSamurai/fhirtone`), every command prints stable selectors you can paste into the next one,
has `--json` output and meaningful exit codes, and the evidence (each HTTP exchange, the rule link) is there to check a
failure without guessing. An agent can write a suite next to an IG, run it and explain the result.

**Contents:** [1. Install](#1-install) · [2. Run test suites](#2-run-test-suites) · [3. Write tests](#3-write-tests) ·
[4. Add a server](#4-add-a-server) · [5. Share suites and servers](#5-share-suites-and-servers) · [Architecture](#architecture) ·
[Use with coding agents](#use-with-coding-agents)

## 1. Install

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

**The CLI in one screen** (`fhirtone --help` for everything, `--json` on the read commands):

```sh
fhirtone ls                                   # suites and servers from the configured sources
fhirtone suites transaction                   # find tests by text, suite or suite#case
fhirtone plan fhir-r4#crud                    # tests, features and fixtures — no server needed
fhirtone run fhir-r4#crud --server hapi,candle # run suites × servers, results go to the store
fhirtone results latest --status fail         # outcomes of the last run, one per line
fhirtone show fhir-r4#crud/read --server hapi # one test with its HTTP exchanges (--previous: diff with the run before)
fhirtone runs                                 # recent runs
fhirtone ui                                   # browse results at http://127.0.0.1:4790
fhirtone report latest --out report.html      # one offline HTML file to share
```

## 2. Run test suites

Needs Docker for servers that fhirtone starts itself (or set a server's URL, see the note below).

1. **Create a test project.** `init` writes `fhirtone.config.ts` that takes the suites and servers of this repo
   (any git repo or folder works as a source; add more with `--from`):

   ```sh
   fhirtone init try-fhirtone && cd try-fhirtone
   fhirtone suites                        # the available suites: fhir-r4, sql-on-fhir, …
   fhirtone plan fhir-r4#crud             # the tests of one case, without any server
   ```

   Commands take test selectors: `fhir-r4` is a suite (the tests of one spec), `fhir-r4#crud` one case in it,
   `fhir-r4#crud/read` one test. `fhirtone suites fhir-r4` lists the cases.

2. **Run a suite on a disposable server** — `fhirtone run <suite> --server <server>`. Here fhirtone starts HAPI in
   Docker, runs the CRUD case of `fhir-r4` on it, and removes it:

   ```sh
   fhirtone run fhir-r4#crud --server hapi
   ```

3. **More tests, more servers.** Several selectors at once; each server is a column in the result:

   ```sh
   fhirtone run fhir-r4#crud fhir-r4#transaction --server hapi,candle
   ```

4. **Read the result** in `fhirtone ui` (see [Read results](#read-results)).

> **Tests write data.** They create, update and delete resources (for example the `fhir-r4` fixtures truncate
> Patient, Encounter and Observation). Servers that fhirtone starts are thrown away after the run. To test a server
> that is already running, set its URL (`HAPI_URL`, `AIDBOX_URL`, …), but only for a server whose data you can lose:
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

## 3. Write tests

**A suite is a folder, a case is a file, a test is a rule.** The same tree gives the selectors that every command
takes: `fhir-r4` (suite) → `fhir-r4#crud` (case) → `fhir-r4#crud/read` (test).

```
suites/fhir-r4/                 folder name = suite id
  package.json                  npm name and version + "fhirtone": which spec, which cases
  cases/crud.ts                 one case: export default defineCase({ title, fixtures, tests })
  cases/search.ts
  cases/transaction.ts
```

`package.json` is an ordinary npm package file. The `fhirtone` key names the spec the suite checks and the order
of the cases:

```json
{
  "name": "@fhirtone/fhir-r4",
  "version": "1.0.1",
  "fhirtone": {
    "title": "FHIR Core R4",
    "spec": { "canonical": "http://hl7.org/fhir/R4", "version": "4.0.1" },
    "cases": ["crud", "search", "transaction"]
  }
}
```

A suite's `suite.ts` puts the SDK's REST helpers on `ctx.fns`, so a test shows each request as it goes over the
wire — method, path, headers and body:

```ts
// suites/fhir-r4/suite.ts
import { defineFns, rest } from "fhirtone";
export const suite = defineFns({ ...rest });   // get, post, put, patch, delete and matchGet, matchPost, …
```

A case is plain TypeScript. Shortened from [suites/fhir-r4/cases/crud.ts](suites/fhir-r4/cases/crud.ts):

```ts
import { suite } from "../suite";

export default suite.defineCase({
  title: "CRUD: create, read, update, delete, history",
  spec: "http.html",                                          // relative to fhirtone.spec.canonical
  quote: "FHIR is described as a 'RESTful' specification based on common industry level use of the term REST.",

  // Data the tests need: created on first use (once per case and server), deleted after the case.
  fixtures: {
    patient: { resources: { pt: { resourceType: "Patient", name: [{ family: "CrudRead" }], birthDate: "1990-02-03" } } },
  },

  tests: {
    // ---- 3.1.0.2 read
    // "read" is the test id: results are kept and compared by it, so do not rename it lightly.
    read: {
      title: "[3.1.0.2] read returns 200 and the same content", // [3.1.0.2] = the section of the spec
      spec: "http.html#read",                                   // the rule: http://hl7.org/fhir/R4/http.html#read
      quote: "The read interaction accesses the current contents of a resource.",   // the spec's own words
      features: ["interaction:Patient.read"],                   // not in the server's CapabilityStatement → unsupported
      readOnly: true,                                           // the runner checks that the test only reads
      fixtures: ["patient"],
      async test(ctx) {
        const { pt } = ctx.fixtures.patient;
        await ctx.fns.matchGet({ path: `Patient/${pt.id}` }, {  // one request, one partial match
          status: 200,
          body: { id: pt.id, name: [{ family: "CrudRead" }], birthDate: "1990-02-03" },
        });
      },
    },

    // ---- 3.1.0.8 create
    create: {
      title: "[3.1.0.8] create returns 201 with id, Location and meta.versionId",
      spec: "http.html#create",
      quote: "The server SHALL populate the id, meta.versionId and meta.lastUpdated with the new correct values.",
      features: ["interaction:Patient.create"],
      async test(ctx) {
        const r = await ctx.fns.post({
          path: "Patient",
          headers: { Prefer: "return=representation" },
          body: { resourceType: "Patient", name: [{ family: "CrudCreate" }] },
        });
        ctx.match(r, { status: 201, headers: { location: /Patient\// }, body: { id: ctx.is.Id, meta: { versionId: ctx.is.Id } } });
      },
    },
  },
});
```

What a test gets in `ctx`:

- `ctx.fns.get/post/put/patch/delete(path, …)` — one HTTP request each, answer `{ status, headers, text, body }`;
  `matchGet/matchPost/…` also check it with one `ctx.match`. Every call is recorded as evidence. 4xx and 5xx are
  returned, not thrown, so error behaviour can be tested.
- `ctx.server` — the server under test: `fetch`, plus `read`, `create`, `search`, … for fixtures and setup.
- `ctx.match(actual, pattern)` — checks only what the pattern lists; `ctx.is.Id`, `"#^Patient/"` (a regex) and
  `"present?"` match by kind instead of by value.
- `ctx.gen` — test data: `ctx.gen.patient({ birthDate: "2000-01-01" })`, `observation`, `transaction`, …
- `ctx.fixtures.<name>` — what the fixtures prepared; `ctx.ok(r)` — a preparation step that must succeed.

How the result is decided:

| Status | When |
|---|---|
| pass | the test finished |
| fail | an assertion failed or the test threw: the server breaks the rule |
| unsupported | the server does not declare a `features` entry, or the test called `ctx.unsupported(reason)` |
| error | the test could not check the rule: a fixture or `ctx.ok` failed, or it timed out |

The conventions behind it:

- **One test, one rule.** The title starts with the section of the spec (`[3.1.0.2]`) or a requirement id
  (`[exp-6]`), and `spec` links to the page. The matrix groups results by these.
- **Fail only for the spec.** What the server does not declare is `unsupported`, not a failure; a broken setup
  is `error`.
- **Tests write data.** Writes use generated data or fixtures; fhirtone deletes what was created after the case.
  Mark a test `readOnly` only when it only reads.
- **Version the suite.** Bump `version` in `package.json` when tests change: every result stores it.

Start a suite of your own with the generators, then edit the files:

```sh
fhirtone new suite my-ig --spec http://hl7.org/fhir/R4 --spec-version 4.0.1   # suites/my-ig/: package.json, cases/, README
fhirtone new case my-ig basics                                                # suites/my-ig/cases/basics.ts, listed in package.json
fhirtone plan my-ig                                                           # tests, rule links and features — no server
fhirtone run my-ig --server hapi,candle
```

References: [package format](docs/suite-package.md), [tests, fixtures and `ctx`](docs/testsuite.md),
[test data generators](docs/testsuite.md#generators), [matcher](docs/match.md).

## 4. Add a server

**A server is a class** in `servers/<id>/server.ts`. The folder name is the id that `--server` takes. The class
says how to reach the server (`fetch`, with auth if needed) and, optionally, how to start and stop it. fhirtone
either **attaches** to a running server through its URL or **manages** one: starts it in Docker on a free port
for the run and removes it afterwards.

Generate an adapter that attaches through `MY_FHIR_URL`, then check it:

```sh
fhirtone new server my-fhir --title "My FHIR"     # servers/my-fhir/server.ts + README
export MY_FHIR_URL=http://localhost:8080/fhir
fhirtone caps --against my-fhir                   # what its CapabilityStatement supports
fhirtone repl --server my-fhir 'metadata Patient' 'search Patient'
fhirtone run fhir-r4#crud --server my-fhir
```

An attached server needs only a base URL and `fetch`:

```ts
import { FHIRServer, resolve } from "fhirtone";

export default class MyFhir extends FHIRServer {
  title = "My FHIR";
  base = process.env.MY_FHIR_URL ?? "";
  fetch(input: RequestInfo | URL, init?: RequestInit) {
    return fetch(resolve(this.base, input), init);   // add auth headers here
  }
}
```

A managed server adds `start`. [servers/candle/server.ts](servers/candle/server.ts) starts the
`docker-compose.yaml` next to it, or attaches when `CANDLE_URL` is set (shortened):

```ts
import { ComposeServer, type StartOpts } from "fhirtone";

export default class Candle extends ComposeServer {
  title = "fhir-candle (latest)";
  base = process.env.CANDLE_URL ?? "";
  async start(opts: StartOpts) {
    if (this.base) return;                           // attach: that server is left running
    await this.up(opts, `http://localhost:${opts.port}/fhir/r4`, { FHIRTONE_CANDLE_PORT: String(opts.port) });
  }                                                  // stop() runs `docker compose down -v`
}
```

Optional `import(files)` and `truncate(types)` give fixtures a faster server-specific path. The
[server reference](docs/server.md) covers the contract, auth, a full walkthrough and an offline check with a
mock server; each adapter in [servers/](servers) has a README.

## 5. Share suites and servers

Suites and servers can live in any git repo under `fhirtone/suites/<id>/` and `fhirtone/servers/<id>/`
(for example, next to an IG) and be added through `sources` in the config or a registry —
a git repo of small JSON entries, see [registry/README.md](registry/README.md).

**As npm packages.** A suite package can be installed with npm (or `bun add`) like any dependency. Every **direct** dependency in your
`package.json` whose own `package.json` has a `fhirtone` key is a suite. Its id is the package name without the
scope, and `run` / `plan` accept either name. fhirtone never downloads anything during a run: it reads what is
already in `node_modules`.

No config and no `sources` are needed; the server can be a folder in the same project
(`servers/local/server.ts`, the attached class from [Add a server](#4-add-a-server) with `base = process.env.LOCAL_URL`):

```sh
npm install fhirtone <suite-package>       # e.g. a scoped package: @acme/my-ig-tests
export LOCAL_URL=http://localhost:8080/fhir  # a disposable server: the tests write and delete data
npx fhirtone plan my-ig-tests                # short name
npx fhirtone run @acme/my-ig-tests --server local   # or the full package name; "#case" works with both
```

The suite packages in this repo (`suites/*`, e.g. `@fhirtone/fhir-r4`) have the same format; they are not
published to npm yet — `npm pack` one and install the `.tgz` to try this path. Suite ids must be unique across
`sources`, local `suites/` and installed packages: two suites with one id stop the run with both locations in the
message. A dependency declared in `package.json` but not installed is named in the "no suite" error.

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

Modules and files: [docs/architecture.md](docs/architecture.md).

## Use with coding agents

fhirtone ships an agent skill, [skills/fhirtone/SKILL.md](skills/fhirtone/SKILL.md): how to run suites, read the
evidence, write tests and add servers. It works on its own, without a checkout — the reference docs come from
the CLI (`fhirtone docs <topic>`). Install it with one command:

```sh
npx skills add HealthSamurai/fhirtone            # Claude Code, Codex, Cursor and other agents; -g for all projects
```

In Claude Code you can also use the plugin marketplace:

```
/plugin marketplace add HealthSamurai/fhirtone
/plugin install fhirtone@fhirtone
```

**In Hyper.** [integrations/hyper](integrations/hyper) is a Hyper plugin: agents call `fhirtone.suites`,
`fhirtone.run` (a background job that reports back when the run ends), `fhirtone.results` and `fhirtone.show`,
and the canvas shows a run as a suite × server matrix and each test with its HTTP requests and responses. Link the
folder into the plugin directory: `ln -s "$PWD/integrations/hyper" ~/.hyper/user/fhirtone`.

Then give the agent a spec question and a target, for example:

- “Write a fhirtone suite for FHIR R4 conditional update. Cover zero, one and multiple matches.”
- “Add a batch entry order test to the transaction case in fhir-r4. Compare HAPI and Aidbox against the R4 rule.”
- “Check whether Patient family search is case-insensitive. Show the HTTP evidence from two servers.”

The agent writes `suites/<id>/cases/<case>.ts` with stable ids, rule links and feature gates, runs `plan`, then
the tests on at least two disposable servers, and checks each difference against the spec and the recorded
exchanges: a wrong test is fixed; a server deviation is reported without weakening the assertion.
