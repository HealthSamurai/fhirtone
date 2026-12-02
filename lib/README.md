# fhirtone-suite-fhir262

The tests of [fhir262](https://github.com/HealthSamurai/fhir262) (Apache-2.0, commit dba12c6), ported to fhirtone.

```
fhirtone/suites/fhir262-crud/        CRUD/basic-test.ts
fhirtone/suites/fhir262-search/      Search/basic.ts, Search/intervals.ts
fhirtone/suites/fhir262-validation/  validation/*.ts
fhirtone/lib/fhir262.ts              connection.rest.* and the fhir262 matchers on top of fhirtone's server
```

The test bodies are unchanged. Only the header differs: `@jest/globals` → `bun:test`, and `connection`
comes from `lib/fhir262.ts`, where `rest.read/create/search/…` are real HTTP calls through fhirtone's
`server` (so every request shows up on the test page) instead of a per-server adapter.
