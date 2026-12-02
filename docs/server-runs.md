# Class server conformance runs

Each row is a real run of `bun src/cli.ts run hello fhir-crud fixture-import sql-on-fhir --server <id>`. Cells show **pass / fail / unsupported / error**; no tests were skipped. These are measurements of the tested versions, not promises that other builds behave the same way.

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
- **Medplum:** metadata returned `application/json`, not the FHIR JSON content type expected by hello. The transaction completed, but neither fixture could be read by its requested client-assigned ID (404).
- **SQL on FHIR:** the five non-reference servers failed two capability assertions; 186 dependent tests were unsupported. Sof-js ran all 188: the nine failures were one CSV column-order assertion and eight boundary-function cases.
