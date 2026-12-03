---
name: fhirtone
description: Write and run FHIR conformance test suites with fhirtone. Use for testing specs and IGs against FHIR servers, adding fixtures, wrapping servers, or investigating test results.
---

# fhirtone

A suite package groups related cases for one spec. See [R4 CRUD](suites/fhir-r4/cases/crud.ts), [search](suites/fhir-r4/cases/search.ts), [transactions](suites/fhir-r4/cases/transaction.ts) and [SQL on FHIR engine tests](suites/sql-on-fhir/cases/engine.ts).

1. **Find the rule.** Identify its spec version and section. Distinguish required behavior from allowed alternatives before choosing an assertion.
2. **Add a case.** Use `fhirtone new suite <id>` for a new [suite package](docs/suite-package.md); `fhirtone new case <id> <case>` creates `cases/<case>.ts` and registers it in `package.json`. Export `defineCase` with a flat test map. Bump the package version when tests change. Give tests stable ids and `[section-id]` or `[3.1.0.2]` anchors in their titles. Declare `features` against `/metadata`. Missing required interactions are `unsupported`; omitted optional flags let the test run. See the [native test reference](docs/testsuite.md).
3. **Isolate data.** Use disposable servers, lazy fixtures for shared setup, and fresh generated resources for tests that mutate data. Mark a test `readOnly: true` only if its own requests are safe. Fixture imports can overwrite ids; cleanup deletes them instead of restoring old contents.
4. **Assert the spec, not the implementation.** Use the [matcher reference](docs/match.md) for `ctx.match` and `ctx.is`. Check HTTP status explicitly. `ctx.ok(r)` is for preparation requiring a non-null JSON body, not a check on a possibly empty response. Use `ctx.unsupported(reason)` for a discovered prerequisite, not a failed spec assertion.
5. **Compare at least two servers.** Inspect the plan, then requests, responses and failure paths. Recheck the spec and fixture assumptions. Fix test bugs; document actual deviations without loosening requirements to make a server pass.

```sh
bun src/cli.ts ls
bun src/cli.ts plan 'fhir-r4#crud/read'              # inspect without starting a server
bun src/cli.ts caps fhir-r4#crud --against hapi
bun src/cli.ts run fhir-r4#crud --server hapi,aidbox # use disposable servers with prerequisites configured
bun src/cli.ts ui                                # inspect HTTP evidence and versioned cells
bun src/cli.ts report latest --out report.html   # review for sensitive data before sharing
bun test src && bun run typecheck
```

**Adding a server?** Use the [adapter reference](docs/server.md) for `FHIRServer`, attach vs managed startup, ports, auth, import and truncate. Keep server-specific setup out of suites. See the [README](README.md) for installation, configuration and the run architecture.
