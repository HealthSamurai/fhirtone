# fhirtone-server-medplum

[Medplum](https://github.com/medplum/medplum) server (Postgres 18 + Redis 7) as a fhirtone server
(`fhirtone/servers/medplum/`). Set `MEDPLUM_URL` (…/fhir/R4) to use an existing instance; otherwise
`start()` runs the containers, Medplum on port 18120 (`FHIRTONE_MEDPLUM_PORT`). Requests carry a bearer
token from the seeded admin (`MEDPLUM_EMAIL` / `MEDPLUM_PASSWORD`, defaults admin@example.com / medplum_admin).
`config.json` and `init.sql` come from fhir262 (Apache-2.0); the signing key in it is the public local-dev key.
