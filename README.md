# fhirtone

Conformance testing for FHIR specs and IGs: **suites × servers → matrix**.

- **Suite** — ordinary `bun:test` files in `fhirtone/suites/<id>/` of any repo (an IG repo, a separate repo).
- **Server** — `fhirtone/servers/<id>/server.ts` in any repo: base URL (or `start()`), auth headers, and
  admin code for what the spec does not standardise (`load`, `reset`, …).
- **Framework** — how a suite is run. `bun`: fhirtone runs `bun test` with a preload that injects the
  server and reads bun's JUnit report.
- **Registry** — a git repo with `suites/<id>.json` / `servers/<id>.json` pointing at those repos.

```ts
import { describe, test, expect } from "bun:test";
import { server, requires } from "fhirtone";

requires("interaction:Patient.create").describe("create", () => {
  test("[http-create] returns 201", async () => {
    expect((await server.callPOST("/Patient", { resourceType: "Patient" })).status).toBe(201);
  });
});
```

`requires()` skips when the server's CapabilityStatement (or its admin code) lacks the capability;
the report shows that as **unsupported** with the reason, not as a failure.

```
cd examples/run
bun ../../src/cli.ts ls                         # registry contents
bun ../../src/cli.ts run                        # all suites × all servers
bun ../../src/cli.ts run fhir-search --server hapi
```

A run writes `.fhirtone/reports/<runId>/`: `plan.json`, `results.ndjson`, `run.json`, `matrix.html`.
Set `<SERVER>_URL` (e.g. `HAPI_URL`) to test a running instance instead of starting one.

Prototype repos: `~/fhirtone-registry`, `~/fhirtone-suite-crud`, `~/fhirtone-suite-search`,
`~/fhirtone-server-aidbox`, `~/fhirtone-server-hapi`.
