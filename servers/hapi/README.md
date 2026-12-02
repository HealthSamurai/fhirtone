# HAPI FHIR JPA

`bun src/cli.ts run hello fhir-crud fixture-import --server hapi` starts HAPI v8.8.0-1 with a disposable Postgres 18 database. Like fhir262, this is FHIR R4 (4.0.1) at `/fhir`, with FHIR JSON requests and no authentication. Supply `HAPI_URL` (the full FHIR base) to attach instead; the runner will not stop an external instance.

The runner chooses free ports. Set `FHIRTONE_HAPI_PORT` or `FHIRTONE_HAPI_DB_PORT` to pin them. Standalone `docker compose up -d` from this folder defaults to 18090 and 18091. The adapter imports fixtures with transaction PUTs, truncates individual types via the base class, and uses `$expunge` for a full reset of a managed stack. Only run write suites against disposable data.
