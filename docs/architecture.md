# fhirtone — how it works

The whole path of one run: from `fhirtone run` to a cell in the matrix. What a suite author writes is in
[design.md](design.md); the server class is in [server.md](server.md). Marked **(planned)** = not built yet.

## 0. The core idea

![core idea](img/core-idea.png)

Source: `docs/diagrams/boards/idea.ts` (Wireframer + Diagramer: `wireframer.open({ file: "docs/diagrams" })`).

1. **A suite is a package.** `package.json` describes it without executing code. Each native `cases/<id>.ts` file exports `defineCase` with tests by id, fixtures and plain data. A bun:test package uses `cases/<id>.test.ts` instead.
2. **A server is a class.** `server.ts` extends `FHIRServer`; the only thing it must give is `fetch` that
   knows the URL and the auth. Everything else is built on that `fetch`.
3. **They meet only in the runner.** For each test it checks features, sets up fixtures, builds one `ctx`
   and calls `test(ctx)`. `ctx.server` is the server class with a recording `fetch`.
4. **The result is a matrix:** suites × servers. Each cell contains results for its cases, with HTTP evidence per test.

## 1. The pieces

![pieces of a run](img/pieces.png)

Source: `docs/diagrams/boards/pieces.ts`.


```
 fhirtone.config.ts ──► sources (paths, git repos)
                           │ discover by folder convention
             ┌─────────────┴─────────────┐
      suites/<id>/                servers/<id>/server.ts
       package.json               (class extends FHIRServer:
       cases/<case>.ts             start, fetch with auth, truncate, import)
             └─────────────┬─────────────┘
                        runner  (src/run.ts + src/frameworks/native.ts)
                           │ per server: start → ready → CapabilityStatement
                           │ per native case: fixtures → tests → cleanup
                           ▼
                 results (one per test × server)
                  ├─ store: SQLite + files (.fhirtone/)
                  ├─ report: matrix.html, results.ndjson, junit.xml
                  └─ UI: localhost:4790, live while the run goes
```

| piece | file | knows about |
|---|---|---|
| CLI | `src/cli.ts` | arguments → `run(config)` |
| sources | `src/sources.ts`, `src/suite-package.ts` | where packages and servers live; git checkout; `import "fhirtone"` resolves to this repo |
| server base | `src/server.ts` | `FHIRServer`: lifecycle, `fetch`, FHIR interactions, `truncate`, `import` |
| runner | `src/run.ts` | the loop over servers and suites, results, events, store |
| native framework | `src/frameworks/native.ts` | one suite on one server: features, fixtures, tests, cleanup |
| suite API | `src/suite.ts`, `match.ts`, `is.ts`, `gen.ts` | what suite code sees (`ctx`) |
| store, report, UI | `src/store/`, `report.ts`, `src/ui/` | results on disk and on screen |

A suite never imports a server, a server never imports a suite. They meet only in the runner, through
`FHIRServer`.

## 2. One run, step by step

```
$ fhirtone run fhir-r4#crud smoke#hello --server aidbox,hapi
```

1. **Config.** `fhirtone.config.ts` → `sources: ["."]`, `out`, `store`.
2. **Sources.** Each source is a folder or `git+<url>#<ref>` (cloned into a cache, pinned to a sha).
   Every source gets `node_modules/fhirtone` → this checkout, so `import … from "fhirtone"` works in it.
3. **Discover.** `suites/<id>/package.json` with a `fhirtone` key and `servers/<id>/server.ts` (also under `fhirtone/` in any repo).
   The same id from two sources is an error. Discovery reads the manifest and checks the case files and order without importing case code.
4. **Plan.** For each suite: the list of `case/test` ids, titles, anchors and source lines — before any server
   is touched. The UI shows the empty matrix now.
5. **Per server** (one after another today):
   1. `new Aidbox()` — the class from `servers/aidbox/server.ts`.
   2. `start({ port, runId, dir, log })` if the class has it. The runner gives a free block of 10 ports
      and a unique `runId` (the docker compose project name). A server that is already running
      (`AIDBOX_URL` set) returns at once.
   3. `ready()` — poll `metadata` until 200.
   4. `capabilities()` → parsed once into `caps` (interactions, search params, operations per type);
      `version()` → name and version for the report header.
   5. **Per suite:** the selected framework executes its cases (§4 for native).
   6. `stop()` if the runner started it.
6. **Results** stream as they come: each one goes to the store, to `results.ndjson` and as an event to
   the UI. Every planned test ends with exactly one result — a missing one becomes `error`, never silence.
7. **Report.** `matrix.html`, `junit.xml`, totals in the log.

## 3. How the server gets into a test

The server author writes one class:

```ts
// servers/aidbox/server.ts
export default class Aidbox extends FHIRServer {
  base = process.env.AIDBOX_URL ?? "";

  async start({ port, runId, dir }: StartOpts) { /* docker compose up on `port` */ }

  fetch(input: RequestInfo | URL, init?: RequestInit) {
    const req = new Request(resolve(this.base, input), init);       // relative → FHIR base
    req.headers.set("authorization", "Basic " + btoa(`${this.clientId}:${this.secret}`));
    return fetch(req);
  }

  async truncate(types?: string[]) { /* fast way: SQL; default is search + DELETE */ }
}
```

`fetch` is the only required method. All FHIR interactions in the base class are built on it:

```
ctx.server.read("Patient", "1")
   └─► request("GET", "Patient/1")
         └─► this.fetch("Patient/1", …)        ← the server's own fetch: base URL, auth
```

For each test (and each fixture) the runner makes a thin per-test copy of the instance. Only `fetch` is
replaced; everything else is the server's own code:

```ts
const s = Object.create(inst);                  // same instance underneath, own `fetch`
s.fetch = jsonBody(                             // r.body = parsed JSON (off with config { json: false })
            fhirDefaults(                       // accept / content-type: application/fhir+json, unless given
              record(inst.fetch, exchanges)));  // every request + response saved for this test
ctx.server = s;
```

So:

- **Everything is recorded**, whatever the test calls — `fetch`, `read`, `search`, or a method the server
  class adds itself (`ctx.server.sql(…)` on Aidbox) — because all of them end in `this.fetch`.
- **Auth and base URL are the server's business.** The suite never sees tokens or hosts.
- **Server-specific extras** are just methods: a test asks for them with a feature (`features: ["sql"]` →
  unsupported where the class has no `sql`).
- **The real instance is shared** by all suites on that server in this run (one login, one container).

## 4. One suite on one server

The native framework processes selected cases in manifest order (or filename order when `fhirtone.cases` is omitted). Within each case:

```
plan:      ids in key order; `after` moves tests later
for each test:
   1. features      → checked against caps            ✗ → unsupported (test not called)
   2. fixtures      → set up on first use, memoized   ✗ → unsupported / error "fixture <key>: …"
   3. ctx           → server copy, match, is, gen, fixtures, data (case data + test data), …
   4. test(ctx)     → with timeout
   5. readOnly?     → any write request of the test (not of its fixtures) turns pass into fail
   6. result        → pass / fail / unsupported / error + HTTP calls + mismatches + line
cleanup:   delete everything created, newest first
```

How a thrown thing becomes a status:

| thrown | status |
|---|---|
| nothing | pass |
| `match` / `expect` failure, any other error | fail |
| `Unsupported` (`ctx.unsupported(why)`) | unsupported |
| `SetupError` (`ctx.ok(r)` on non-2xx), timeout | error |

## 5. How fixtures are loaded

Two kinds of test input:

- `data` — plain values (inputs, expected results, tables) in `ctx.data`. Never sent to the server.
- `fixtures` — data loaded **into the server** before the tests that need them. That is what this section is about.

A fixture belongs to a case and lives as long as the case runs on one server.

```
test "vread" needs ["versioned"]
   │
   ├─ memo has "versioned" for this server?  yes → same value, same outcome
   │                                         no  ↓
   ├─ its own features met?                  no  → unsupported (memoized)
   ├─ its own fixtures (recursively, cycle → error)
   ├─ truncate: ["Patient"]                  → server.truncate(["Patient"])
   ├─ resources: { v1, … } in key order      → server.create(each), "@key" → "Type/<id>"
   ├─ setup(ctx)                             → ctx.resources = created; may call the server
   └─ value = setup's return ?? created resources       (memoized: pass, or the failure)
```

- **Once per case × server.** The first test that needs it pays; the rest get the same object. A failed fixture
  is not retried: every test that needs it gets the same `error`.
- **Its HTTP calls are copied** into each test that uses it, marked `fixture <key>`, so a test's report
  shows how its data was made.
- **Its resources are tracked** like the tests' ones and deleted at the end of the case.
- **Data files.** Paths are relative to the suite folder; different cases can import the same files:

  ```ts
  fixtures: {
    population: { import: ["data/patients.ndjson", "data/observations.ndjson"] },
  },
  ```

  The default importer keeps ids with transaction PUTs and tracks committed writes for cleanup. A server may override it with its own bulk loader.
- **Packages (planned).** `fhirtone.packages` in the manifest lists FHIR packages to install once
  per server before the suite, for profile and terminology suites.

**Truncate and shared servers (planned).** `truncate` wipes a type. The server config says whether that is
allowed (`owned: true` for servers fhirtone started or marked disposable). On a shared server a fixture
with `truncate` makes its tests `unsupported`.

## 6. Cleanup

```
POST Patient         → 201 Location: Patient/a1          created: [Patient/a1]
POST /  (transaction)→ 200, entry 201 Encounter/e1, …     created: [..., Encounter/e1, Observation/o1]
...end of case
DELETE Observation/o1, Encounter/e1, Patient/a1           (newest first: references point backwards)
log: cleanup: deleted 15 of 15 created resources
```

Native suites also track committed import writes, including PUT updates. `cleanup: false` or `FHIRTONE_KEEP=1` skips deletion. See [cleanup](design.md#11-cleanup).

## 7. Results

```ts
{ suite: "fhir-r4", server: "hapi", test: "crud/vread",
  status: "pass", ms: 12, line: 88, anchors: ["http-vread"],
  reason?, message?,                       // mismatch list / stack for fail and error
  exchanges: [                             // fixture calls first, then the test's own
    { note: "fixture versioned", method: "POST", url, reqHeaders, reqBody, status: 201, resHeaders, resBody, ms },
    { method: "GET", url: ".../Patient/7f3a/_history/1", status: 200, ... } ] }
```

Stored in SQLite (`.fhirtone/results.db`) and as files per run (`.fhirtone/reports/<run>/`). The UI reads
the store and follows a live run through events (`cell` started / finished, `test` done).

## 8. What runs where

| | where | when |
|---|---|---|
| suite manifest read | runner process | discovery |
| `server.start / ready / stop` | runner process | once per server per run |
| native fixtures, tests, cleanup | runner process, in-process calls | per case per server |
| the server itself | docker / remote | outside fhirtone |

Native cases run in-process. The bun:test framework starts Bun with its preload and the package’s `cases/*.test.ts` files.

## 9. Planned next

- **Parallel.** Servers in parallel (each has its own ports and instance). Inside a suite tests stay
  sequential; later `readOnly` tests in parallel, after their fixtures are set up.
- **Shared servers.** On a server fhirtone does not own, run only `readOnly` tests and fixtures without
  `truncate`.
- **Timeouts that stop the test.** Pass `ctx.signal` into every server call.
- **Repeatable data.** `ctx.gen` with a seed, usable as a library.
- **Legacy compatibility.** All shipped servers now use `FHIRServer`. Keep the `defineServer` loader for older external adapters and examples; see [class servers and legacy compatibility](server.md#class-servers-and-legacy-compatibility).
