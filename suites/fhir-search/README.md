# fhir-search

28 native FHIR R4 search conformance tests for Patient and Observation. Run `bun src/cli.ts plan fhir-search` to list their IDs and capability requirements. For example, `bun src/cli.ts run 'fhir-search#search-token' --server hapi` runs the token group.

The `chart` fixture creates three patients and two observations on first use. A unique identifier system and family names isolate each run on a shared server. Tests use the IDs assigned by the server, perform only reads, and leave cleanup to the native runner.
