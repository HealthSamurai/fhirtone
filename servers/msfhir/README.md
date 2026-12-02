# fhirtone-server-msfhir

[Microsoft FHIR Server](https://github.com/microsoft/fhir-server) (R4, SQL Server 2025 Developer) as a
fhirtone server (`fhirtone/servers/msfhir/`). Security is off. Set `MSFHIR_URL` to use an existing instance;
otherwise `start()` runs both containers, FHIR on port 18110 (`FHIRTONE_MSFHIR_PORT`). SQL Server has no
arm64 image, so on Apple silicon it runs under emulation and the first start is slow.
