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

Evidence after a run: `fhirtone ui`, or `.fhirtone/reports/<run-id>/results.ndjson` — one JSON line per test with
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
