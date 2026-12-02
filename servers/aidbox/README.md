# fhirtone-server-aidbox

Aidbox as a fhirtone server (`fhirtone/servers/aidbox/`).

- Existing instance: set `AIDBOX_URL` (FHIR base, e.g. `http://localhost:8080/fhir`), `AIDBOX_CLIENT_ID`, `AIDBOX_CLIENT_SECRET`.
- Otherwise `start()` brings up Aidbox + Postgres with docker compose; needs `AIDBOX_LICENSE` in env.

The local R4 (4.0.1) stack uses the `root` Basic client and `fhirtone-root` dev secret by default. It enables fhir262's search and validation settings, including hybrid terminology. FHIR requests use `/fhir`; typed truncation uses the Aidbox `$sql` endpoint outside that prefix. Authentication is not forwarded to a different origin. Run `bun src/cli.ts run hello fhir-crud fixture-import sql-on-fhir --server aidbox` against disposable data.
