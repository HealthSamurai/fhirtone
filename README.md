# fhirtone

Conformance testing for FHIR specs and IGs: **suites × servers → matrix**.

## This repo (monorepo)

```
src/         the toolkit: runner, preload, FHIRServer base class, store, UI
suites/      test suites — fhir-crud, fhir-search, fhir-transaction, fhir262-crud / -search / -validation
lib/         code shared by suites (fhir262 helpers)
servers/     servers under test — aidbox, hapi, candle, medplum, msfhir (server.ts + docker-compose)
registry/    registry entries (for suites and servers kept in other repos)
docs/        design — docs/server.md is the server interface
examples/    early sketches
```

```
bun src/cli.ts run                                   # all suites × all servers (fhirtone.config.ts)
bun src/cli.ts run fhir-crud --server aidbox         # one suite, one server
AIDBOX_URL=http://localhost:18080/fhir bun src/cli.ts run fhir-crud --server aidbox   # an already running server
```

Suites and servers can also live in other repos as `fhirtone/suites/<id>/` and `fhirtone/servers/<id>/`
and be added through `sources` or a registry — the rest of this README describes that.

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

Results go to a **store**, set by `store` in the config or `--store`:

- `"files"` (default) — `.fhirtone/reports/<runId>/`: `run.json`, `plan.json`, `cells.json`, `results.ndjson`, `matrix.html`
- `"sqlite:.fhirtone/results.db"` — one SQLite file
- `"postgres://user:pw@host/db"` — a Postgres database
- a list, e.g. `["sqlite:…", "files"]` — write to all, read from the first

`fhirtone copy --from files --to sqlite:results.db` moves history between stores.

**Versions.** Each server × suite pair of a run is a *cell*. A cell records the suite's git sha and spec
version, the server software name and version (from its CapabilityStatement) and the adapter's git sha.
Every result belongs to a cell, so it can always be traced to the versions that produced it.

**UI** (`bun src/ui/server.ts --config …`) has separate screens:
- *Results* — the matrix. Columns are servers, each "latest" or a specific run; the same server can be
  added twice to compare versions. Opens on failing tests; a failed cell shows a short "expected / got".
- *Test* — one test: why it failed (expected / received), the test code with the failing line marked,
  and every HTTP call the test made (request and response with headers and body), one tab per column.
- *Runs* — list of runs; *Run* — live progress; *New run*.

HTTP calls are recorded by the client that tests use (`server.callGET` …): credentials are hidden,
bodies are cut at 20 KB, and they are stored with the result.
Set `<SERVER>_URL` (e.g. `HAPI_URL`) to test a running instance instead of starting one.

Everything lives in this repo: `suites/`, `servers/`, `registry/` (the old separate prototype repos are gone).

## Open and share the conformance report

After a run, start `bun src/cli.ts ui` and open <http://127.0.0.1:4790>. Use `--config`, `--host`, and `--port` to override the defaults. This is a local trusted-user UI (it can launch runs); bind to loopback unless you provide your own authentication. Request logging is off unless `--log-requests` is set.

The main page compares the newest recorded cell per suite and server. Expand a specification section or follow **Spec ↗** to the requirement. Rates count passes out of pass + fail + error; unsupported and skipped tests are separate. A multi-anchor test contributes to each cited section; unanchored tests appear under **Other**. URLs preserve suite, server, section, outcome and title filters. Click a server heading for limitations, failures and history, or a test for HTTP evidence.

```sh
bun src/cli.ts report latest --out report.html       # same latest-per-cell snapshot as the UI
bun src/cli.ts report <run-id> --out one-run.html    # only this run
```

Open or send the HTML itself: no server, network or companion files are required. The export includes bounded request/response evidence for failed and errored tests (4,096 characters per body); full stored exchanges remain in the local UI. Known credential headers and token fields are masked, **not all clinical or personal data**. Review evidence before sharing. All commands read the configured store; `report --store files:<dir>` can open an alternate one.
