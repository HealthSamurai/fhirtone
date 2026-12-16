# sql-on-fhir

The SQL on FHIR v2 API ([operations](https://build.fhir.org/ig/HL7/sql-on-fhir/operations.html), 3.0.0-ballot):
`$sql-run` and `$sql-export`, plus the shared ViewDefinition engine tests run through `$sql-run` with inline
resources.

- Titles carry the spec's requirement ids: `[run-4]`, `[com-10]`, `[exp-6]`, `[cap-2]` …
- `data/sof.ndjson` — 3 patients, 4 observations, 2 Groups, 3 ViewDefinitions, 2 SQLQuery and 2 SQLView Libraries,
  ids `ftsof-*` (the views only see `ftsof-*` rows, so they work on a server full of other data); loaded with
  `import` (the server's `import()`; sof-js writes into its SQLite store). Each API case imports it as its `data` fixture.
- Many `$sql-run` and `$sql-export` scenarios are ported from the reference implementation's HTTP tests,
  [sqlRun.test.js](https://github.com/FHIR/sql-on-fhir.js/blob/b38530d/sof-js/tests/server/sqlRun.test.js) and
  [sqlExport.test.js](https://github.com/FHIR/sql-on-fhir.js/blob/b38530d/sof-js/tests/server/sqlExport.test.js)
  (John Grimes, MIT), on this data instead of Synthea.
- Helpers are the suite object in [suite.ts](suite.ts), called in tests as `ctx.fns.<name>`: the REST helpers
  `get` / `post` (and `matchGet` / `matchPost`) for `$sql-run`; `kickOff`, `exportRun` (kick-off, poll, manifest) and
  `download` for `$sql-export`; `sqlQuery` / `sqlView` build inline SQL Libraries. The code is in [lib.ts](lib.ts).

Eight cases, one per spec section:

| Case | Spec | Tests |
|---|---|---|
| [capability](cases/capability.ts) | CapabilityStatement: both operations at system level, partial support (`cap-*`) | 3 |
| [run](cases/run.ts) | `$sql-run`: naming the subject, inline `resource` and Bundles, request validation, errors | 17 |
| [formats](cases/formats.ts) | output formats: default, `_format` vs `Accept`, csv header, Binary envelope, `_format=fhir` and the SQL to FHIR type mapping, `_limit` | 24 |
| [filters](cases/filters.ts) | `patient`, `group`, `_since`; unresolvable filter values | 13 |
| [sqlquery](cases/sqlquery.ts) | SQLQuery and SQLView subjects: `parameters`, `context` (supporting artefacts), dependencies | 18 |
| [export](cases/export.ts) | `$sql-export` job: kick-off, polling, manifest, downloads, output names, filters, parameters, `context`, cancel | 12 |
| [export-errors](cases/export-errors.ts) | `$sql-export` rejected requests: status, `issue.code` and `expression` at kick-off | 18 |
| [engine](cases/engine.ts) | the shared ViewDefinition engine tests | 144 |

[engine](cases/engine.ts) is the shared JSON test suite in `engine/`, copied from
[sql-on-fhir.js/tests](https://github.com/FHIR/sql-on-fhir.js/tree/b38530d/tests) (MIT), one explicit test per JSON
case with its view, resources and expected rows inline: `engine/<file>.<title>`. The file is generated:
edit the JSON and run `bun suites/sql-on-fhir/engine/generate.ts`. A server without `$sql-run` can still run them through its own
`viewRun()` adapter hook (feature `op:sql-run or viewRun`); Aidbox maps it to its pre-ballot `ViewDefinition/$run`.

```
fhirtone run sql-on-fhir --server sof-js
fhirtone run sql-on-fhir#export-errors --server sof-js
fhirtone run sql-on-fhir#engine/fn_boundary --server sof-js
```
