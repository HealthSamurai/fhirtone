# sof-js

[sof-js](https://github.com/FHIR/sql-on-fhir.js/tree/main/sof-js), the SQL on FHIR reference server
(`$sql-run`, `$sql-export`), as a fhirtone server.

- Running instance: `SOFJS_URL=http://localhost:3000`.
- Otherwise fhirtone starts it from `SOFJS_DIR` (default `~/sql-on-fhir.js/sof-js`; run `bun install` there
  once) on a free port, with a copy of its SQLite database, and removes the copy at the end.
