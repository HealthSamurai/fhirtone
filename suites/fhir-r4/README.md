# fhir-r4 — FHIR Core R4

Conformance of the [FHIR R4 RESTful API](https://hl7.org/fhir/R4/http.html) and [search](https://hl7.org/fhir/R4/search.html).
A suite package (see [docs/suite-package.md](../../docs/suite-package.md)); three cases:

| Case | Tests | What |
|------|-------|------|
| [crud](cases/crud.ts) | 18 | create / read / vread / update / delete / history, errors, `Prefer`. `[3.1.0.8]` in a title is the section of http.html. |
| [search](cases/search.ts) | 28 | Patient and Observation search: parameter types, modifiers, prefixes, paging, includes. The `chart` fixture ([search-chart.ts](search-chart.ts)) creates three patients and two observations under a unique identifier system, so runs do not see each other on a shared server. |
| [transaction](cases/transaction.ts) | 18 | transaction and batch. The [case catalogue](../../notes/transaction-batch-cases.md) links each test to its R4 rule; [measured differences](../../docs/server-runs.md#r4-transactions-and-batches) are kept apart from the tests. |

```sh
bun src/cli.ts plan fhir-r4                       # all 64 tests
bun src/cli.ts plan fhir-r4#search                # one case
bun src/cli.ts run fhir-r4#crud/read --server hapi
```

Run against **test servers**: the cases create, update and delete Patients and Observations. The runner deletes
what each case created at its end. Transaction cases use fresh identities; optional conditional and version-aware
interactions follow the CapabilityStatement. An unadvertised batch interaction gets one harmless read probe
(HAPI 8.8.0 omits `batch` but executes both batch cases).
