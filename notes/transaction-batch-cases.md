# R4 transaction and batch case catalogue

Target: FHIR 4.0.1, system-level `POST [base]` (not `POST [base]/Bundle`, which stores a Bundle). Test names below are keys in the [R4 transaction case](../suites/fhir-r4/cases/transaction.ts); their result ids are `transaction/<test>`. The oracle is R4; the Clojure tests supply scenarios, not portable response literals. `old` / `new` below are `box/test/box/transaction_test.clj` / `transaction_new_test.clj` in Aidbox's internal transaction tests.

| Test | R4 section | Scenario source | Expected behavior |
|---|---|---|---|
| `empty` | [Transaction rules][tx], [response][resp] | `operations/bundle_test.clj:16–40` (valid-bundles) | A transaction with no entries is valid. Return 200 and a transaction-response with no entries. Omit empty arrays on the wire. |
| `created-metadata` | [Response][resp], [create][create] | new `location-in-response:1254` | POST creates a Patient: 201 entry, Location identifies the stored Patient, and for a versioned resource the ETag identifies its version. Don't require a returned representation. |
| `forward-reference` | [Transaction rules][tx], [Bundle references][refs] | new `bundle-with-urn-uuid-in-fhir-format:1164`; `issue-1737-test:1116` | An Observation before its new Patient can reference the Patient fullUrl. A fresh read shows the assigned Patient reference; a separate, pre-existing Patient reference stays unchanged. |
| `read-after-update` | [Transaction rules][tx], [response][resp] | spec processing steps 3–4; old `test-transaction:406` | Submit GET before PUT on an existing Patient. GET sees the updated resource and is still the first response entry. PATCH shares PUT's processing phase; this case does not require PATCH support. |
| `delete-before-create` | [Transaction rules][tx], [conditional create][cc] | spec processing steps 1–2 | A conditional POST listed before DELETE must create a replacement (201), not reuse the existing match (200); the deleted identity is gone. |
| `create-before-update` | [Transaction rules][tx], [conditional update][cu] | spec processing steps 2–3 and overlapping resolved identities | A conditional PUT listed first would create on an empty database. After the POST phase it matches the new Patient: writes overlap and the transaction must fail without leaving any Patient. |
| `rollback` | [Transaction rules][tx], [response][resp] | old `test-transaction:499,537`; new `test-transaction:372,413` | A valid update and an independent failing read in one transaction yield 4xx/5xx and one OperationOutcome. Reading the updated target shows its original content. |
| `overlapping-writes` | [Transaction rules][tx] | old `test-transaction:517`; new `test-transaction:391` | Two PUTs to the same identity must fail, even though the old regression expected success. Original content survives. |
| `invalid-entry` | [Bundle invariants][bundle], [response][resp] | spec bdl-3; compare `operations/bundle_test.clj:54–71` (validation, not execution) | Entry in a transaction without `request` is invalid: error response, one OperationOutcome, no write. Do not prescribe issue text. |
| `conditional-create` | [Conditional create][cc] | new `if-not-exists-header-test:1556–1577` | First POST with `request.ifNoneExist` creates (201); repeat with changed content returns 200, no duplicate and original content unchanged. |
| `ambiguous-create` | [Conditional create][cc], [response][resp] | new `if-not-exists-header-test:1593` | Two existing matches fail the conditional POST (412 as a stand-alone interaction). The transaction must return an error and one OperationOutcome, with both originals unchanged and no third row. |
| `conditional-update` | [Conditional update][cu] | old `test-transaction:581`; new `test-transaction:459` | PUT to a search URL without a resource id creates on zero matches, then updates the same identity on one match (201, then 200). |
| `conditional-delete` | [Conditional delete][cd] | spec §3.1.0.7.1 | DELETE by identifier with one match removes that Patient, not a separately identified control. No multiple-delete capability needed. |
| `stale-if-match` | [Version-aware update][ifmatch], [transaction][root] | spec version-aware update; compare old `test-transaction:368` (entry headers) | After advancing an existing Patient by one version, a PUT with the previously valid `ifMatch` must not overwrite it. A stand-alone stale precondition is 412; at the transaction boundary assert an error, one OperationOutcome and unchanged version. |
| `conditional-reference` | [Transaction rules][tx] | new `conditional-reference-test:1692` | A search reference with exactly one match is persisted as a reference to that Patient. |
| `missing-reference-match` | [Transaction rules][tx] | new `conditional-reference-test:1628` | A conditional reference with zero matches rejects the transaction; no Observation is stored. |
| `batch-reads` | [Batch rules][batch], [response][resp] | old `test-transaction:154`; new `test-transaction:93` | Two independent reads return 200/batch-response, with a successful entry per read and the right resource in each input slot. |
| `batch-mixed` | [Batch rules][batch], [response][resp] | old `test-transaction:341`; new `test-transaction:214` | An absent Patient read between two independent POSTs gets 404 at that index. Outer status is 200; both creates get 201 and are independently readable. |

**Deliberate exclusions.** No Aidbox-format references, custom headers/Prefer modes, search-bundle upsert, bulk upsert, access policies, database history/isolation overrides, validation modes, timing or cache-query counts. `operations/bundle_test.clj` also tests `$validate` and custom profile slices; `fhir/batch_validator_test.clj` tests the asynchronous `$batch-validate` job, not the REST batch interaction. Neither supplies portable expectations about these endpoints. Do not reject every non-transaction Bundle type: R4 explicitly permits other types at server discretion. No interdependent writes in batches. No server-wide truncation.

[root]: https://hl7.org/fhir/R4/http.html#transaction
[tx]: https://hl7.org/fhir/R4/http.html#trules
[batch]: https://hl7.org/fhir/R4/http.html#brules
[resp]: https://hl7.org/fhir/R4/http.html#transaction-response
[create]: https://hl7.org/fhir/R4/http.html#create
[cc]: https://hl7.org/fhir/R4/http.html#ccreate
[cu]: https://hl7.org/fhir/R4/http.html#cond-update
[cd]: https://hl7.org/fhir/R4/http.html#3.1.0.7.1
[ifmatch]: https://hl7.org/fhir/R4/http.html#concurrency
[refs]: https://hl7.org/fhir/R4/bundle.html#references
[bundle]: https://hl7.org/fhir/R4/bundle.html#invs
