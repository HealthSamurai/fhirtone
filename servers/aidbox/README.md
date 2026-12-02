# fhirtone-server-aidbox

Aidbox as a fhirtone server (`fhirtone/servers/aidbox/`).

- Existing instance: set `AIDBOX_URL` (FHIR base, e.g. `http://localhost:8080/fhir`), `AIDBOX_CLIENT_ID`, `AIDBOX_CLIENT_SECRET`.
- Otherwise `start()` brings up Aidbox + Postgres with docker compose; needs `AIDBOX_LICENSE` in env.
