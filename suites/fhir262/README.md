# fhir262 — tests of HealthSamurai/fhir262, ported

The bun:test files of [fhir262](https://github.com/HealthSamurai/fhir262) (Apache-2.0, commit dba12c6), run by
fhirtone's `bun` framework: one case per file in `cases/*.test.ts`. They call the server through
[lib/fhir262.ts](../../lib/fhir262.ts). See [lib/README.md](../../lib/README.md).

    bun src/cli.ts run fhir262 --server hapi
