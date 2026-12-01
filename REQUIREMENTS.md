# fhirtone — requirements

Status: draft v2, 2026-12-01. Supersedes the 2026-11-30 draft.
Architecture proposal: [ARCHITECTURE.md](ARCHITECTURE.md).

**fhirtone** is a conformance testing toolkit for FHIR specifications and
Implementation Guides. Tests are plain code written against an abstract server
interface; test modules can come from different places and are combined into a
single run against one or more servers, producing a test × server matrix with
traceability to the normative statements of the spec.

## 0. Actors and use cases

| Actor | Wants to |
|---|---|
| **Spec author / WG** | keep tests next to the spec text, see which SHALLs have no tests, publish a matrix with the IG |
| **Module author** | write tests in TypeScript with `bun test`, run them locally against the reference implementation in milliseconds |
| **Implementer / vendor** | run one or several modules against their own server, read failures, submit results to a public matrix |
| **Reference implementer** | run the suite in CI in-process, without network or containers |
| **Matrix maintainer** | collect runs from many vendors, show who passes what, at which module version |

Use cases that MUST work in the MVP:

- U1. `cd sql-on-fhir.js && bun test` — a module author runs the module's tests
  against the in-process reference implementation, no config file needed.
- U2. `fhirtone run` — run modules from a config against several servers,
  get `run.json` + `results.ndjson` and an HTML matrix.
- U3. `fhirtone run --server acme --module sql-on-fhir` — a vendor runs one
  module against their own URL.
- U4. `fhirtone coverage` — list normative statements of the spec and which
  tests cover them.

## R1. Tests are plain code

- Tests are ordinary `bun test` files (`describe` / `it` / `expect`) in
  TypeScript or JavaScript. No YAML/JSON test DSL, no proprietary runner
  syntax a module author has to learn first.
- A module test file must still run with a bare `bun test` (U1). fhirtone
  adds capabilities on top (server injection, capability skips, anchors,
  reports); it does not replace the test runner.
- Table-driven cases (e.g. the ~144 shared SQL on FHIR ViewDefinition JSON
  cases in `FHIR/sql-on-fhir.js/tests/*.json`) are turned into `it()` calls by
  ordinary code (a loop/generator). The JSON files stay the source of truth;
  no generated test files are committed.
- Tests are deterministic and order-independent within a file group; a test
  never depends on another file having run.

## R2. Tests run against an interface, not against HTTP

- A module declares an **interface** — the contract of the spec it tests, in
  TypeScript, e.g. `SofServer { capabilities, reset, load, run, export }`.
- Tests depend only on that interface. The concrete implementation (**adapter**)
  is chosen by configuration, never imported by the test.
- Adapter kinds:
  - `http` — any server reachable by base URL (the default for vendors);
  - in-process — a reference library called directly (fast, no network, CI);
  - vendor-specific — contributed by a vendor, may live in the vendor's repo
    (e.g. loads data through a proprietary bulk API).
- **Protocol-level checks** (status codes, `Content-Location`, `Retry-After`,
  async polling, `Prefer: respond-async`, OperationOutcome shape) live behind a
  separate, narrow HTTP-level interface (`HttpProbe`). Tests using it only run
  against servers reachable over HTTP; semantic tests stay transport-agnostic.
- Each server exposes **capabilities**, derived by default from its
  CapabilityStatement (`rest.operation`, `rest.resource`, formats) and
  overridable in config. A test that requires a capability the server does not
  declare is reported as **skipped (unsupported)**, never as failed.
- Missing capability (skip) and broken capability (fail) are distinguishable:
  a server declaring `$sql-export` that returns 404 fails.

## R3. Modules are first-class

- A **module** is the unit of tests: id, spec reference (canonical + version),
  interface, adapters, tests, fixtures and a requirements source.
- Modules can live **anywhere**: inside an IG repository, in a separate git
  repository, in a local folder, or in a published npm package.
- A module has no dependency on fhirtone internals beyond a small public SDK
  (`fhirtone` package: `defineModule`, `test` helpers, `HttpProbe`).
- A single run can combine **several modules against one server** (e.g.
  SQL on FHIR + terminology + core REST against one product).
- Modules may depend on other modules' interfaces (e.g. SQL on FHIR terminology
  tests reuse a `TerminologyServer` interface) but never on their tests.
- A module is versioned by its source: git commit sha (+ dirty flag) or package
  version. Every result records the exact module version it came from.

## R4. Tests can live next to the specification

- A module can sit directly inside an IG repository (e.g. `tests/` next to
  `input/`), so the spec text and its tests change in the same commit.
- The same module can equally live in a separate repo (today:
  `FHIR/sql-on-fhir.js`, per SQL on FHIR constitution principle III). Moving it
  is a file move plus a config change, not a rewrite.
- Generated artefacts (matrix, reports, generated tests) are never committed
  (constitution principle V); they are produced at build/run time.

## R5. Run configuration

- A config file `fhirtone.config.ts` (TypeScript, type-checked) declares:
  - **modules** — where to get each one: local path, `git url#ref`, npm package;
  - **servers** — name, base URL, auth (by reference to an env var / secret,
    never a literal), and per module: which adapter, adapter options,
    capability overrides;
  - optional **matrix** selection — which modules run against which servers
    (default: every module a server configures).
- Resolved module sources are pinned in `fhirtone.lock` (sha / version /
  integrity) so a run can be reproduced.
- One command (`fhirtone run`) runs the selected modules against each selected
  server. Filters: `--server`, `--module`, `--grep`, `--anchor`.
- Secrets never appear in config, logs, reports or the matrix.

## R6. Results, matrix and coverage

- The primary result format is open and stable: `run.json` (run metadata) +
  `results.ndjson` (one line per test × server), with a published JSON Schema.
  JUnit XML is an export for CI systems, not the source of truth.
- Each result line records: module id + version, server name, test id (stable,
  derived from file + describe path + title), status
  (`pass | fail | skip | unsupported | error`), duration, anchors, failure
  message and a bounded diff.
- The **matrix** is test × server, grouped by module and describe block, with
  summary rows per module and per anchor.
- A test can carry anchors to normative statements (e.g. `[exp-6]`). fhirtone
  reads the spec's statement list (for SQL on FHIR: the
  `Requirements/fromNarrative` resource, 97 statements) and computes coverage:
  SHALL/SHOULD statements without tests are listed; unknown anchors are errors.
- The matrix is rendered as HTML two ways from the same data: a static export
  (a directory of HTML + JSON, embeddable in an IG build or GitHub Pages) and,
  later, a served page with history and submissions.
- Vendors can run the suite themselves and submit `run.json` + `results.ndjson`;
  submissions are marked *self-reported* unless re-run by the matrix host.

## R7. Fixtures and isolation

- Test data is declared by the module (FHIR resources in JSON/NDJSON, or
  generated in code) and loaded through the module interface (`load`), so each
  adapter decides how to load it (in-memory, REST transaction, bulk import).
- A server declares an isolation mode: `reset` (adapter can wipe state),
  `tenant` (each run/file gets its own tenant/base URL) or `shared` (data is
  namespaced by a run-scoped tag/id prefix and cleaned up best-effort).
- Tests that cannot be isolated on a `shared` server are marked
  `needs: ["reset"]` and are skipped (unsupported) there.

## R8. Non-functional

- Runtime: Bun only for the runner and SDK. No Docker, no database needed to
  run tests or produce the static matrix.
- An in-process run of the SQL on FHIR ViewDefinition suite finishes in seconds.
- Long operations (`$sql-export` polling) have per-test timeouts set by the
  module, overridable per server.
- Everything in the project is in English.

## Non-goals (for now)

- Replacing the HL7 IG Publisher or the FHIR validator.
- A test DSL or record/replay of HTTP traffic.
- Certification. The matrix shows results, it does not certify.
- Managing server lifecycles (containers). An adapter may start a server, but
  fhirtone does not ship container orchestration (unlike fhir262).

## Open questions (with proposed answers in ARCHITECTURE.md §10)

1. How the server abstraction reaches `bun test`.
2. A server implementing several modules: adapter per module or one server.
3. Module resolution, versioning and pinning.
4. Report format, matrix rendering, public hosting and vendor submissions.
5. Fixtures and isolation on a shared server.
6. Where the SQL on FHIR module lives (WG decision; architecture supports both).
