# Class server conformance runs

The table records the original comparison, before the fixture fixes described below. Each row is a real run of `bun src/cli.ts run hello fhir-crud fixture-import sql-on-fhir --server <id>`. Cells show **pass / fail / unsupported / error**; no tests were skipped. These are measurements of the tested versions, not promises that other builds behave the same way.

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

Previously the importer trusted the outer HTTP status. It now checks the transaction-response and every entry before counting a chunk as imported. Rerun `bun src/cli.ts run hello fixture-import --server medplum`: expect one `hello` failure (media type) and two fixture setup errors (`Invalid id`), not two failed read assertions. The IDs and conformance assertions are unchanged.
