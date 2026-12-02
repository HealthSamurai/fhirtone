# Medplum

`bun src/cli.ts run hello fhir-crud fixture-import --server medplum` starts Medplum with Postgres 18 and Redis 7. The FHIR base is `/fhir/R4`. The adapter logs in at `/auth/login`, exchanges the PKCE authorization code at `/oauth2/token`, then sends the bearer token only to the same origin. Set `MEDPLUM_EMAIL` and `MEDPLUM_PASSWORD` to override the local dev account (`admin@example.com` / `medplum_admin`).

Use `MEDPLUM_URL=http://localhost:18120/fhir/R4` to attach without starting or stopping containers. The runner picks free ports or honors `FHIRTONE_MEDPLUM_PORT`, `FHIRTONE_MEDPLUM_DB_PORT` and `FHIRTONE_MEDPLUM_REDIS_PORT`; standalone Compose defaults are 18120, 18121 and 18122. The adapter writes a temporary copy of `config.json` with the selected ports. The supplied config and `init.sql` come from fhir262; the signing key is for local development only. Import uses standard FHIR transactions, not direct database writes.

Medplum 5.2.17 rejected the fixture’s non-UUID IDs (`400 Invalid id` inside an HTTP 200 transaction-response) and returned `application/json` for metadata despite the FHIR JSON Accept header. The runner reports the former at fixture setup. See the [direct HTTP probes and suite outcomes](../../docs/server-runs.md#medplum-5217-564ed95-metadata-and-fixture-ids).
