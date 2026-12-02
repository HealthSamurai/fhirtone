# HL7 fhir-candle

`bun src/cli.ts run hello fhir-crud fixture-import --server candle` starts a disposable Candle container. The `--r4 r4` option selects the in-memory R4 (4.0.1) tenant at `/fhir/r4`. Requests use FHIR JSON without authentication. Import and cleanup use standard FHIR interactions; the adapter does not bypass unsupported server operations.

Set `CANDLE_URL=http://localhost:18100/fhir/r4` to use an existing test instance without managing its lifecycle. The runner picks a free port unless `FHIRTONE_CANDLE_PORT` is set; `docker compose up -d` in this directory defaults to 18100.
