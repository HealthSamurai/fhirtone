# sql-on-fhir

The SQL on FHIR v2 API ([operations](https://build.fhir.org/ig/HL7/sql-on-fhir/operations.html), 3.0.0-ballot):
`$sql-run` and `$sql-export`, plus the shared ViewDefinition engine tests run through `$sql-run` with inline
resources.

- Titles carry the spec's requirement ids: `[run-4]`, `[com-10]`, `[exp-6]`, `[cap-2]` …
- `data/sof.ndjson` — patients, observations, a Group, two ViewDefinitions and two SQLQuery Libraries,
  ids `ftsof-*`; loaded with `import` (the server's `import()`; sof-js writes into its SQLite store).
Two cases:

- [api](cases/api.ts) — `$sql-run` and `$sql-export` (44 tests). Helpers are in [lib.ts](lib.ts).
- [engine](cases/engine.ts) — the shared JSON test suite in `engine/`, copied from
  [sql-on-fhir.js/tests](https://github.com/FHIR/sql-on-fhir.js/tree/b38530d/tests) (MIT), one explicit test per JSON
  case with its view, resources and expected rows inline: `engine/<file>.<title>` (144 tests). The file is generated:
  edit the JSON and run `bun suites/sql-on-fhir/engine/generate.ts`. A server without `$sql-run` can still run them through its own
  `viewRun()` adapter hook (feature `op:sql-run or viewRun`); Aidbox maps it to its pre-ballot `ViewDefinition/$run`.

```
fhirtone run sql-on-fhir --server sof-js
fhirtone run sql-on-fhir#engine/fn_boundary --server sof-js
```
