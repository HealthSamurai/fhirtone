---
name: fhirtone
description: Write and run FHIR conformance test suites with fhirtone. Use for testing specs and IGs against FHIR servers, adding fixtures, wrapping servers, or investigating test results.
---

# fhirtone

A suite package groups related cases for one spec. See [R4 CRUD](suites/fhir-r4/cases/crud.ts), [search](suites/fhir-r4/cases/search.ts), [transactions](suites/fhir-r4/cases/transaction.ts) and [SQL on FHIR engine tests](suites/sql-on-fhir/cases/engine.ts).

1. **Find the rule.** Identify its spec version and section. Distinguish required behavior from allowed alternatives before choosing an assertion.
2. **Add a case.** Use `fhirtone new suite <id>` for a new [suite package](docs/suite-package.md); `fhirtone new case <id> <case>` creates `cases/<case>.ts` and registers it in `package.json`. Export `defineCase` with a flat test map. Bump the package version when tests change. Give tests stable ids, a `spec` link to the rule and a `[3.1.0.2]` or `[req-id]` anchor in the title (see below). Declare `features` against `/metadata`. Missing required interactions are `unsupported`; omitted optional flags let the test run. See the [native test reference](docs/testsuite.md).
3. **Isolate data.** Use disposable servers, lazy fixtures for shared setup, and fresh generated resources for tests that mutate data. Mark a test `readOnly: true` only if its own requests are safe. Fixture imports can overwrite ids; cleanup deletes them instead of restoring old contents.
4. **Assert the spec, not the implementation.** Use the [matcher reference](docs/match.md) for `ctx.match` and `ctx.is`. Check HTTP status explicitly. `ctx.ok(r)` is for preparation requiring a non-null JSON body, not a check on a possibly empty response. Use `ctx.unsupported(reason)` for a discovered prerequisite, not a failed spec assertion.
5. **Compare at least two servers.** Inspect the plan, then requests, responses and failure paths. Recheck the spec and fixture assumptions. Fix test bugs; document actual deviations without loosening requirements to make a server pass.

**Test data:** `ctx.gen` builds JSON, the server call sends it. Overrides replace whole fields (shallow merge);
nothing is validated against an IG. All generators and their defaults: [Generators](docs/testsuite.md#generators).

```ts
const a = await ctx.server.resources.create(ctx.gen.patient({ birthDate: "1950-01-01" }));
const b = await ctx.server.resources.create(ctx.gen.patient({ birthDate: "2010-06-15" }));
ctx.match(await ctx.server.read("Patient", a.id!), { status: 200, body: { birthDate: "1950-01-01" } });
```

## A suite in your own project

No `fhirtone` in PATH? Run a local checkout with Bun — no network, no global install; on first use fhirtone
links itself as `node_modules/fhirtone` in your project so `import … from "fhirtone"` resolves:

```sh
alias fhirtone="bun $HOME/fhirtone/src/cli.ts"   # path to your checkout; `fhirtone --version` checks it
```

```sh
mkdir my-ig-tests && cd my-ig-tests
# "." = your suites; the fhirtone repo = ready-made server adapters (hapi, candle, aidbox, …) and suites
echo 'export default { sources: [".", "git+https://github.com/HealthSamurai/fhirtone#main"] };' > fhirtone.config.ts
fhirtone new suite my-ig --spec http://hl7.org/fhir/R4 --spec-version 4.0.1   # suites/my-ig/package.json
fhirtone new case my-ig read                                                  # suites/my-ig/cases/read.ts
fhirtone plan my-ig                        # each test with its rule link, features and fixtures; no server
fhirtone run my-ig --server hapi,candle    # disposable servers in Docker; tests write data
fhirtone ui                                # matrix → test → HTTP requests and responses
```

Each test carries two links to its requirement, both kept in every result:

- `spec: "http.html#read"` — the rule's URL, resolved against `fhirtone.spec.canonical`
  (→ `http://hl7.org/fhir/R4/http.html#read`). `fhirtone plan` prints it as `rule:`; results store it as `spec`.
- `[3.1.0.2]` in the title — the anchor the matrix groups by. Only a dotted section number (`3.1.0.2`) or a
  hyphenated requirement id (`exp-6`, `search-result`) counts; `[read]` stays part of the title.

## Find tests

The catalogue of what you **can** run (configured sources + installed npm suites; no server, no results):

```sh
fhirtone suites                    # every suite: id, version, title, source, cases, test count
fhirtone suites fhir-r4            # its cases (id or npm package name)
fhirtone suites fhir-r4#crud       # test ids with title, rule link and features
fhirtone suites if-match           # search ids, titles, rule links and anchors
```

Each line starts with a selector for `fhirtone plan <selector>` (fixtures) or `fhirtone run <selector> --server <id>`.
A search with no match exits 1; an unknown suite case exits 2.

## Read results

Plain text from the store; no server is started, no jq or file paths needed (`--json` on each for the same data):

```sh
fhirtone runs                                    # saved runs: id, status, suites × servers, counts
fhirtone results --status fail,error             # latest finished run (its id is printed), one line per test
fhirtone results <run-id> --server hapi          # a given run, one server; an empty selection exits 0
fhirtone show fhir-r4#crud/read --server hapi --run <run-id>          # status, message/reason, rule, versions, HTTP
fhirtone show fhir-r4#crud/read --server hapi --run <run-id> --body   # + request/response headers and bodies
```

Pass the run id printed by `results` to `show --run` to stay on one run. `show … --previous` adds the same test
on the same server in the newest earlier finished run that has it: status, suite/server versions, the
message/reason and each run's HTTP lines side by side, or says there is no earlier record.

What `exchanges` cover: the test's own requests and its fixtures' setup. **Cleanup is not in them** — the
DELETEs of tracked writes run after the case and appear only as a `cleanup: deleted N of M` line in the progress
log of `run` on stderr, not in its stdout summary (and in `.fhirtone/reports/<run-id>/events.ndjson`). So a missing DELETE in `show` is not a leak; check
it on the server (`fhirtone repl --server <id> 'search Patient _count=5'` before and after) or in the adapter.

`caps <suite> --against <server>` predicts only from `/metadata`: `yes` means the test will run, not that it
passes; its exit code is 0 either way. Pass/fail comes from `run` and is read with `results`/`show`. Exit 2 = unknown run, server, status or
test. These read **saved** results; `fhirtone repl` (below) asks a server **now**.

## Ask a server now: `fhirtone repl`

Live, read-only requests through the server's adapter (its auth, its start/stop); nothing is saved. Each command
runs once; without commands you get a `<server>>` prompt (`exit` to leave):

```sh
fhirtone repl --server hapi metadata                     # software, FHIR version, resource list
fhirtone repl --server hapi 'metadata Patient'           # its interactions, search params, operations
fhirtone repl --server hapi 'read Patient/123' 'search Patient name=smith _count=5'
fhirtone repl --server hapi 'get Patient/123/_history'   # any GET below the base; nothing else is allowed
fhirtone repl --server hapi                              # interactive
```

A managed adapter starts the server and `stop()`s it on exit, on Ctrl-C and on error; with `HAPI_URL` set the
adapter attaches and leaves that server running. Exit 1 if any command got HTTP ≥ 400.

**First run with no server, Docker or network** — a synthetic in-process server shipped in the checkout
([details](docs/server.md#check-a-managed-adapter-offline)); run in any empty folder:

```sh
FT=$HOME/fhirtone                     # your fhirtone checkout
echo "export default { sources: [\"$FT\", \"$FT/examples/managed-mock\"] };" > fhirtone.config.ts
MOCK_MODE=ok bun "$FT/src/cli.ts" run 'fhir-r4#crud/read' --server mock     # 1 pass; MOCK_MODE=fail500 → 1 fail
bun "$FT/src/cli.ts" results
MOCK_MODE=ok bun "$FT/src/cli.ts" repl --server mock 'metadata Patient' 'search Patient'
```

Under the hood: `.fhirtone/reports/<run-id>/results.ndjson` — one JSON line per test with
`status`, `anchors`, `spec`, `message` and `exchanges` (method, url, status, headers, bodies up to a limit).
Two lines from a synthetic control ([mock adapter](docs/server.md#check-a-managed-adapter-offline), bodies cut):

```jsonc
// metadata advertises Patient.read, GET /Patient/<id> answers 500 → fail: message + the exchanges that ran
{"test":"crud/read","status":"fail","message":"match: 5 mismatches\n  status: expected 200, got 500 …",
 "exchanges":[{"method":"POST","url":".../Patient","status":201,"note":"fixture patient"},
              {"method":"GET","url":".../Patient/13aa…","status":500}]}
// metadata has no read on Patient → unsupported: reason, empty exchanges (the test's request never ran)
{"test":"crud/read","status":"unsupported","reason":"CapabilityStatement: no read on Patient","exchanges":[]}
```

`fhirtone run` exits 1 when any test fails or errors.

## Developing fhirtone itself

```sh
fhirtone ls
fhirtone plan 'fhir-r4#crud/read'          # inspect without starting a server
fhirtone caps fhir-r4#crud --against hapi
fhirtone run fhir-r4#crud --server hapi,aidbox
fhirtone report latest --out report.html   # review for sensitive data before sharing
bun test src && bun run typecheck          # unit tests and types of fhirtone's own code
```

**Adding a server?** Use the [adapter reference](docs/server.md) for `FHIRServer`, attach vs managed startup, ports, auth, import and truncate. Check a managed adapter's start → fixture → DELETE → stop path, including on fail, with [the offline check](docs/server.md#check-a-managed-adapter-offline). Keep server-specific setup out of suites. See the [README](README.md) for installation, configuration and the run architecture.
