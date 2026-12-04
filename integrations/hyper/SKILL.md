---
name: fhirtone
description: Run fhirtone FHIR conformance suites against FHIR servers and show runs, results matrices and each test's HTTP evidence as canvas pages.
---

# fhirtone in Hyper

fhirtone tests FHIR servers against the spec. A **suite** holds tests tied to spec rules, a **run** executes
them on **servers** and keeps every HTTP exchange as evidence. This plugin drives the fhirtone CLI of this
machine and shows its result store as canvas pages. It adds no store of its own: what the CLI and the fhirtone
web UI show, the pages show too.

## Setup

- **CLI** — the `fhirtone.cli` setting (env `FHIRTONE_CLI`): a fhirtone binary, or `src/cli.ts` of a checkout
  (run with this server's Bun). Empty: the checkout this plugin lives in, else `fhirtone` on PATH.
- **Project** — the folder with `fhirtone.config.ts`. Every function takes `project` (an absolute path). Without
  it: the calling agent's workspace when it has `fhirtone.config.ts`, then the `fhirtone.project` setting, then
  the fhirtone checkout. `fhirtone.where({})` says which one is used and why.
- A new test project: `fhirtone.cli({ args: ["init", "/abs/path/my-tests"] })`.

## Workflow

1. **What can run.** `fhirtone.suites({ query })` lists suites, cases and tests with selectors: `fhir-r4`
   (suite), `fhir-r4#crud` (case), `fhir-r4#crud/read` (test), each with its rule link and features.
2. **Run.** `fhirtone.run({ selectors, servers })` returns at once with the run id and the address of its page.
   End the turn: one message arrives when the run ends. Exit code 1 there means some tests failed or errored,
   not that the run broke.
3. **Read.** `fhirtone.results({ run, status: ["fail", "error"] })`, then
   `fhirtone.show({ test, server, run, body: true })` for the requests and responses of one test.
4. **Show the person.** `canvas.show({ args: { fn: "fhirtone.runView", params: { project, run } } })`: a suite ×
   server matrix and the failures; each failure links to `fhirtone.testView` with the HTTP evidence.
   `fhirtone.page` is the project: its suites and runs.
5. **Anything else** — plan, caps, repl, report, new — `fhirtone.cli({ args })`.
   `fhirtone.cli({ args: ["docs", "testsuite"] })` prints the reference for writing tests.

## Rules

- **Tests write data.** Run them only on disposable servers or servers whose data can be lost. Managed servers
  start in Docker for the run and are removed after it; `env: { HAPI_URL }` attaches to a running server instead.
- **Statuses.** fail = the server breaks the rule; error = the rule could not be checked (setup, timeout);
  unsupported = the server does not declare the feature. Never weaken a test to make a server pass.
- **Writing tests** follows the fhirtone agent skill (`npx skills add HealthSamurai/fhirtone`) and `fhirtone docs`.

## Develop

The plugin lives in the fhirtone repository under `integrations/hyper/`. Mount it by linking that folder into
USER_PLUGINS (`ln -s ~/fhirtone/integrations/hyper ~/.hyper/user/fhirtone`), then `plugins.reload({ name:
"fhirtone" })`. Tests: `bun test` here, or `bun <hyper-code>/script/plugin-test.ts .`; fhirtone's own
`bun test src` runs them too.
