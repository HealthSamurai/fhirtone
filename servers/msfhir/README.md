# Microsoft FHIR Server

`bun src/cli.ts run hello fhir-crud fixture-import --server msfhir` starts an R4 server and SQL Server Developer, waits for `/health/check`, and tears both down afterward. Resources live at the root (no `/fhir` prefix). Security is disabled, as in fhir262. SQL Server **2025**, rather than 2022, is needed for the current image's vector schema. It runs under amd64 emulation on Apple silicon; schema creation can take several minutes.

Set `MSFHIR_URL=http://localhost:18110` to attach to an existing **test** instance without controlling its lifecycle. The runner picks free ports unless `FHIRTONE_MSFHIR_PORT` or `FHIRTONE_MSFHIR_SQL_PORT` is set. Standalone Compose defaults to 18110 and 18111. Fixture import uses standard FHIR transaction PUTs, not SQL.
