# fhirtone — requirements

Status: draft, 2026-11-30.

**fhirtone** is a conformance testing toolkit for FHIR specifications and
Implementation Guides. Tests are plain code written against an abstract server
interface; test modules can come from different places and are combined into a
single run against one or more servers, producing a test × server matrix.

## R1. Tests are plain code

- Tests are ordinary `bun test` files (`describe` / `it` / `expect`) in
  TypeScript or JavaScript. No YAML/JSON test DSL.
- Table-driven cases (e.g. the existing SQL on FHIR ViewDefinition JSON cases)
  are turned into `it()` calls by ordinary code (a loop/generator).

## R2. Tests run against an interface, not against HTTP

- A module declares an interface — the contract of the spec it tests, e.g.
  `SofServer { caps, reset, load, run, export }`.
- Tests depend only on that interface. The concrete implementation (adapter) is
  chosen by the runner, not by the test.
- Adapters:
  - `http` — any server reachable by base URL;
  - in-process — a reference library called directly (fast, no network, CI);
  - vendor-specific adapters, contributed by vendors.
- Protocol-level checks (status codes, `Content-Location`, `Retry-After`,
  async polling, OperationOutcome) live behind a separate, narrow HTTP-level
  interface, so semantic tests stay transport-agnostic.
- Each server exposes capabilities (`caps`, e.g. derived from its
  CapabilityStatement). A test that requires a capability the server does not
  declare is reported as **skipped**, not failed.

## R3. Modules are first-class

- A module is the unit of tests: interface + adapters + tests + fixtures +
  metadata (id, spec, spec version).
- Modules can live **anywhere**: inside an IG repository, in a separate git
  repository, in a local folder, or in a published package.
- A single run can combine **several modules against one server** (e.g.
  SQL on FHIR + terminology + core REST against one product).
- A module is versioned by its source (commit sha / package version); every
  result records the exact module version it came from.

## R4. Tests can live next to the specification

- A module can sit directly inside an IG repository (next to `input/`), so the
  spec text and its tests change in the same commit.
- Generated artefacts (matrix, reports) are never committed; they are produced
  at build/run time.

## R5. Run configuration

- A config file (e.g. `fhirtone.config.ts`) declares:
  - **modules** — where to get each one (local path, `git url@ref`, package);
  - **servers** — name, adapter per module, base URL, auth (by reference to a
    secret / env var, never a literal value);
  - which modules run against which servers.
- One command (`fhirtone run`) runs the selected modules against each
  configured server.

## R6. Matrix and reports

- The result is a matrix **test × server**, grouped by module.
- A test can carry an anchor to a normative requirement of the spec (e.g.
  `[exp-6]`). From anchors fhirtone computes spec coverage: normative
  statements without tests are visible.
- Reports use an open format (JUnit XML and/or `run.json` + `results.ndjson`)
  so vendors can run the suite themselves and submit results.
- The matrix is rendered as an HTML page (served, and/or exported as a static
  page that can be embedded in an IG build).

## Open questions

1. How the server abstraction reaches `bun test`: env vars + a shared
   `server.ts` per module, or a preload script injected by the runner.
2. A server implementing several modules: one adapter per module, or one
   server config with per-module adapters.
3. SQL on FHIR constitution (principle III) currently places the shared test
   suite in `FHIR/sql-on-fhir.js`; moving tests into the IG repo needs WG
   agreement.
4. Who hosts the public matrix and how vendor results are submitted/trusted.
