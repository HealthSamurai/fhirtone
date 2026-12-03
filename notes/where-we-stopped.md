# R4 transaction and batch suite

`suites/fhir-transaction` has 18 cases. All 18 executed on both Aidbox (13 pass / 5 fail) and HAPI (16 / 2), including HAPI's unadvertised batch support. Across six servers there were no setup errors. The [case catalogue](transaction-batch-cases.md) describes the rules; the [server run notes](../docs/server-runs.md#r4-transactions-and-batches) give every deviation and evidence. `bun test src`: 38 passed; `bun run typecheck`: clean.

# Live fixture follow-up

HAPI 8.8.0 reproduced the Patient truncate conflict in `fhir-crud.type-history` (`2026-12-02T23-35-18-425Z-202f5887`). With chart dependents truncated first, type-history passed (`2026-12-02T23-36-44-079Z-98d822dd`). `fixture-import` passed 4/4 across HAPI and Aidbox, including cleanup of both imported IDs on each (`2026-12-02T23-36-44-975Z-f6de0e60`). No cascade was enabled.

Medplum 5.2.17-564ed95: before the importer fix, both transaction PUTs returned `400 Invalid id` inside HTTP 200, then GETs returned 404 (`2026-12-02T23-38-07-797Z-a7ce38c3`). Direct requests confirmed that a UUID PUT/read works with the same token and that metadata returns `application/json`. After checking transaction entries, both fixture tests report setup errors without a read or cleanup of unwritten IDs; hello still fails the media-type assertion (`2026-12-02T23-40-14-919Z-b43df519`). [Probe details](../docs/server-runs.md#medplum-5217-564ed95-metadata-and-fixture-ids). Final HAPI/Aidbox import run: 4/4 (`2026-12-02T23-40-09-808Z-6cfbfa2a`); `bun test src`: 38 passed, `bun run typecheck`: clean.

# Report release verification

A clean local clone of `ecccaea` passed `bun install --frozen-lockfile`, all 36 tests (167 assertions), and `bun run typecheck`. Four suites (hello, fhir-crud, fixture-import, sql-on-fhir) produced 627 real outcomes: sof-js 183 pass / 9 fail / 17 unsupported; Aidbox and HAPI together 36 pass / 9 fail / 372 unsupported / 1 error. The HAPI error was a 409 during fixture cleanup: an Observation still referenced the Patient. These are server/fixture findings, not failures to render the reports.

The clean clone UI rendered all three server columns. Chrome opened the 220 KiB `report latest` snapshot directly via `file://`, displayed 627 outcomes, and expanded the request/response of an Aidbox failure. The original workspace also exported all six servers in about 420 KiB. No push.

Fresh-clone Chrome screenshots: [spec](../docs/report-ui/screenshots/clean-spec.png), [server card](../docs/report-ui/screenshots/clean-server.png), [portable report](../docs/report-ui/screenshots/clean-static.png), [offline failure detail](../docs/report-ui/screenshots/clean-static-detail.png). The same directory contains baseline, production, and narrow-window captures. Reproduce with the commands in README.

# Handoff: fixture imports and conformance runner

## Verified locally

| Server | Suite | Pass / fail / error | Evidence |
| --- | --- | --- | --- |
| Aidbox, `localhost:18080/fhir` | `fixture-import` | 2 / 0 / 0 | Default transaction PUTs, followed by reads of the Organization and its linked Patient. Cleanup deleted both. |
| HAPI FHIR JPA 8.8.0, `localhost:18090/fhir` | `fixture-import` | 2 / 0 / 0 | Same inputs, adapter path, reads and cleanup. |
| sof-js, runner-started copy | `sql-on-fhir` | 179 / 9 / 0 | 188 cases, none skipped or unsupported. SQLite cleanup removed all 12 fixture rows. |

Both live `/metadata` endpoints returned 200. Follow-up reads after the import smoke test returned 410 for both ids on both servers. These results exercise real imports on Aidbox and HAPI, not their full SQL-on-FHIR capabilities. Reports are local under `.fhirtone/reports/`: `2026-12-02T21-34-03-603Z-8b502fb5` (Aidbox/HAPI) and `2026-12-02T21-34-07-242Z-bdaa6a77` (sof-js).

`bun test src`: 25 passed, none failed. `~/hyper-code2/node_modules/.bin/tsc -p .`: clean. With `SOFJS_URL` unset, `bun src/cli.ts caps --against sof-js` started sof-js and returned its R4 CapabilityStatement; the suite comparison listed both SQL operations.

## What changed

- `node_modules` is ignored as a directory or a symlink.
- `suites/fixture-import` is the repeatable two-resource live smoke test. Use `AIDBOX_URL=http://localhost:18080/fhir HAPI_URL=http://localhost:18090/fhir bun src/cli.ts run fixture-import --server aidbox,hapi`.
- The native runner cleans committed import ids as well as created ids. Use dedicated resource ids: cleanup deletes updates, it does not restore overwritten contents. sof-js uses the common importer with a SQLite transaction and a row-level cleanup hook.
- Fixture import supports `git+https://host/repo.git#ref:path/*.ndjson`, including shallow cached snapshots, explicit errors and local-repository tests. See [suite design](../docs/design.md#import-sources) and [server adapters](../docs/server.md#3-data).
- `caps --against` and `run` share the class-server lifecycle. `src/match.test.ts` covers partial matching, arrays, predicates and mismatch paths; repeated regex and length checks now match their documented behavior.

## Open

- The three report faces are implemented. The primary local UI is running at http://127.0.0.1:4790/.
- The nine existing sof-js failures are `engine.basic.column-ordering` and eight `engine.fn_boundary` cases (low/high for decimal, dateTime, date and time). The CLI correctly exits nonzero; these failures were not hidden or reclassified.
