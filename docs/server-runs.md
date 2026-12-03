# Class server conformance runs

The table records the original comparison, before the fixture fixes described below. To select the same tests today, use `bun src/cli.ts run smoke fhir-r4#crud sql-on-fhir --server <id>`. Cells show **pass / fail / unsupported / error**; no tests were skipped. These are measurements of the tested versions, not promises that other builds behave the same way.

Older runs used the suite ids shown in the historical measurements; current commands use suite packages and case selectors.

| Server | hello (1) | fhir-crud (18) | fixture-import (2) | sql-on-fhir (188) |
|---|---:|---:|---:|---:|
| aidbox | 1 / 0 / 0 / 0 | 14 / 4 / 0 / 0 | 2 / 0 / 0 / 0 | 0 / 2 / 186 / 0 |
| candle | 1 / 0 / 0 / 0 | 11 / 3 / 4 / 0 | 2 / 0 / 0 / 0 | 0 / 2 / 186 / 0 |
| hapi | 1 / 0 / 0 / 0 | 16 / 1 / 0 / 1 | 2 / 0 / 0 / 0 | 0 / 2 / 186 / 0 |
| medplum | 0 / 1 / 0 / 0 | 14 / 2 / 2 / 0 | 0 / 2 / 0 / 0 | 0 / 2 / 186 / 0 |
| msfhir | 1 / 0 / 0 / 0 | 14 / 3 / 1 / 0 | 2 / 0 / 0 / 0 | 0 / 2 / 186 / 0 |
| sof-js | 1 / 0 / 0 / 0 | 1 / 0 / 17 / 0 | 2 / 0 / 0 / 0 | 179 / 9 / 0 / 0 |

HAPI, Candle, Medplum and MS FHIR ran in isolated Compose projects. Aidbox used the existing local test instance at `http://localhost:18080/fhir`. Sof-js ran from the local source checkout with its own SQLite copy.

- **HAPI:** the original type-history fixture truncated Patient while an Encounter or Observation still referenced it (HTTP 409). After declaring Observation → Encounter → Patient deletion order, `fhir-crud` passed type-history with no setup errors (17 pass, 1 unrelated stale-if-match failure). `fixture-import` passed both checks on HAPI and Aidbox.
- **Medplum:** the original 404s were secondary: both PUT entries had already failed. See the follow-up below for the server responses and the runner fix.
- **SQL on FHIR:** the five non-reference servers failed two capability assertions; 186 dependent tests were unsupported. Sof-js ran all 188: the nine failures were one CSV column-order assertion and eight boundary-function cases.

## Medplum 5.2.17-564ed95: metadata and fixture IDs

Using a fresh Compose project, direct requests to `/fhir/R4` with the adapter's bearer token showed:

| Request | Response |
|---|---|
| `GET metadata`, `Accept: application/fhir+json` | 200 CapabilityStatement, `Content-Type: application/json; charset=utf-8` |
| `PUT Organization/fhirtone-medplum-probe`, then GET that ID | 400 OperationOutcome `Invalid id`, then 404 |
| `PUT Organization/<fresh UUID>`, then GET that ID | Both 200, with the requested ID |
| `POST Organization`, then GET the server-assigned ID | 201 with a UUID, then 200 |

The fixture importer sent a transaction with **PUT**, not create, for `Organization/fhirtone-import-owner` and `Patient/fhirtone-import-smoke`. Medplum returned HTTP 200 for the transaction but `400 Invalid id` for **each** entry. The same-base, same-token controls distinguish rejection of the fixture IDs from reassignment or an auth/project mismatch. Metadata's media type was also present on the wire, not rewritten by the adapter.

Previously the importer trusted the outer HTTP status. It now checks the transaction-response and every entry before counting a chunk as imported. Rerun `bun src/cli.ts run smoke --server medplum`: expect one `hello/metadata` failure (media type) and two fixture setup errors (`Invalid id`), not two failed read assertions. The fixture resource IDs and conformance assertions are unchanged.

## R4 transactions and batches

`fhir-transaction`, 18 tests, R4 4.0.1. Runs `2026-12-03T00-10-55-741Z-a3675fcb` (Aidbox/HAPI) and `2026-12-03T00-10-58-518Z-390a9ec1` (other four). Each run's `.fhirtone/reports/<run>/results.ndjson` has the request, HTTP response and follow-up exchanges. All tracked IDs were cleaned up. No skips or setup errors. See the [case catalogue](../notes/transaction-batch-cases.md) for precise assertions and normative links.

| Tested server | Pass | Fail | Unsupported |
|---|---:|---:|---:|
| Aidbox (version not reported) | 13 | 5 | 0 |
| HAPI FHIR Server 8.8.0 | 16 | 2 | 0 |
| fhir-candle 0.2026.1124.1345 | 9 | 7 | 2 |
| Medplum 5.2.17-564ed95 | 9 | 8 | 1 |
| FHIR Server for Azure 5.3.6 | 13 | 4 | 1 |
| sof-js | 0 | 0 | 18 |

**Failure investigation.** These are observations on the tested builds and settings, not waivers or claims about all versions. A transaction that fails must return one OperationOutcome with HTTP 4xx/5xx, not 200 with a failed entry. The independent batch tests expect the opposite. Error prose and reason phrases are never matched.

| Case | Observed deviations |
|---|---|
| `created-metadata` | Aidbox and HAPI returned a bare version number rather than an HTTP entity-tag in `entry.response.etag`. HAPI's direct GET had `W/"1"` while its transaction had `"1"` as the JSON string (no embedded quotes). Medplum omitted the ETag for a versioned create; a direct GET returned a weak ETag. R4 specifies response header values here; [the published example](https://hl7.org/fhir/R4/bundle-response.json) shows the quoted weak tag. The test allows either weak or strong quoted tags for the correct version. |
| `read-after-update` | Aidbox and MS FHIR returned the pre-update Patient (`active:true`) for a GET submitted before PUT (`active:false`); GET is the last interaction phase. |
| `delete-before-create` | Aidbox returned 200 for the conditional create (reused the to-be-deleted match), not 201. Candle returned 200 then 201 (DELETE and create outcomes in execution order rather than the input order). MS FHIR rejected the pair as duplicate identities before the delete took effect. |
| `create-before-update` | Conditional PUT must match the just-created POST identity and reject the overlap. Aidbox and MS FHIR instead returned 201/201; a separate identifier search found **two** Patients. Candle returned 201/200 and left one Patient. Medplum returned 400/201 **inside a 200 response** and also left one Patient. |
| `rollback` | HAPI, Candle and Medplum returned outer 200 with 200/404 entries; a fresh GET confirmed the preceding update committed despite the failed read. |
| `overlapping-writes` | Aidbox, Candle and Medplum accepted two PUTs on the same logical Patient (200/200) and persisted the change. |
| `empty` | Medplum returned 400 `Missing bundle entries` for a valid transaction without entries. |
| `invalid-entry` / `ambiguous-create` | Candle and Medplum detected each error (missing request: 400; multiple identifier matches: 412), but put it inside a 200 transaction-response rather than rejecting the transaction. |
| `missing-reference-match` | Candle created an Observation (201 and one search match) even though its conditional Patient reference had zero matches. Medplum did not create an Observation, but returned 200 with an embedded 400 instead of a failed transaction. |
| `conditional-delete` | MS FHIR advertises `Patient.conditionalDelete=single` but returned 400, indicating DELETE by identifier is not supported in this transaction. The target had one unique match and the test included an unrelated control. |

HAPI did not advertise `batch`; a read-only probe returned `batch-response` and both behavioral tests passed. Candle explicitly excludes conditional delete and version-aware update. Medplum and MS FHIR advertise `versioned`, not `versioned-update`. Sof-js advertises neither system interaction and returned no batch-response to the probe; the suite made no resource writes there. No server-specific expected failures or status-code exceptions are encoded in the suite.
