# sof-js

[sof-js](https://github.com/FHIR/sql-on-fhir.js/tree/main/sof-js), the SQL on FHIR reference server
(`$sql-run`, `$sql-export`), as a fhirtone server.

- Running instance: `SOFJS_URL=http://localhost:3000`.
- Otherwise fhirtone starts it from `SOFJS_DIR` (default `~/sql-on-fhir.js/sof-js`; run `bun install` there
  once) on a free port, with a copy of its SQLite database, and removes the copy at the end.

No authentication or `/fhir` prefix is needed. The adapter waits until `$sql-run` returns a seeded Patient row. `sof.request(method, url, options)` exposes status, headers, parsed body and raw text and does not follow redirects, so an export's 303 and opaque output URLs are testable. Fixture import writes to the run's SQLite copy; for an external instance set `SOFJS_DB` to its writable database before running write suites. This does not add FHIR REST interactions that sof-js lacks.

Run `bun src/cli.ts run hello fhir-crud fixture-import sql-on-fhir --server sof-js` to exercise the server.
