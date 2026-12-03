# lib — fhir262 compatibility

The tests of [fhir262](https://github.com/HealthSamurai/fhir262) (Apache-2.0, commit dba12c6), ported to fhirtone.

```
suites/fhir262/cases/crud.test.ts               CRUD/basic-test.ts
suites/fhir262/cases/search-*.test.ts           Search/basic.ts, Search/intervals.ts
suites/fhir262/cases/validation-*.test.ts       validation/*.ts
lib/fhir262.ts                                  connection.rest.* and the fhir262 matchers on top of fhirtone's server
```

The test bodies are unchanged. Only the header differs: `@jest/globals` → `bun:test`, and `connection`
comes from `lib/fhir262.ts`, where `rest.read/create/search/…` are real HTTP calls through fhirtone's
`server` (so every request shows up on the test page) instead of a per-server adapter.
