# fhirtone-server-candle

[fhir-candle](https://github.com/FHIR/fhir-candle) (in-memory FHIR R4 test server) as a fhirtone server
(`fhirtone/servers/candle/`). Set `CANDLE_URL` to use an existing instance; otherwise `start()` runs the
container on port 18100 (`FHIRTONE_CANDLE_PORT`). No admin: no reset, no bulk load.
