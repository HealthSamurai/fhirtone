# fhir-transaction

18 native conformance cases for the [FHIR R4 transaction and batch interaction](https://hl7.org/fhir/R4/http.html#transaction). The [case catalogue](../../notes/transaction-batch-cases.md) links each test ID to its R4 rule, expected result and source (Aidbox's internal transaction tests or the spec). [Measured server differences](../../docs/server-runs.md#r4-transactions-and-batches) are recorded separately from the tests.

```sh
bun src/cli.ts plan fhir-transaction
AIDBOX_URL=http://localhost:18080/fhir HAPI_URL=http://localhost:18090/fhir \
  bun src/cli.ts run fhir-transaction --server aidbox,hapi
```

Run against **test servers**: these cases create, update and delete Patients and Observations. Each case uses fresh identities or UUID identifiers. No fixture truncates a resource type. Follow-up reads and searches check persisted state independently of the response Bundle. The native runner cleans up reported creates; targeted identifier cleanup also covers unexpected commits on failing servers. Cleanup deletes current resources, not their history.

Optional conditional interactions and version-aware updates follow the CapabilityStatement. An unadvertised batch interaction gets one harmless read probe: HAPI 8.8.0 omits `batch` but executes both batch cases. Failed transactions are checked at the outer HTTP boundary; failed batch entries are checked individually. A failing conformance assertion is reported as a failure, not marked unsupported because of a known server difference.
