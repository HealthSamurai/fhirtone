# Expected matrix for these examples (illustrative)

| module / test | aidbox R4 | aidbox R5 | hapi R4 | sof-js R4 |
|---|---|---|---|---|
| **fhir-search** | | | | |
| Patient search › searchset Bundle | pass | pass | pass | unsupported: interaction:Patient.search-type |
| › :exact modifier | pass | pass | pass | unsupported |
| › _include | pass | pass | pass | unsupported |
| › isolation "clean" | via tenant | via tenant | via reset | — |
| **sql-on-fhir** | | | | |
| views › basic › basic attribute (×144) | pass | pass | unsupported: op:sql-run | pass |
| $sql-run › stored › subjectReference | pass | pass | unsupported | pass |
| $sql-run › [com-2] _format wins | fail | fail | unsupported | pass |
| $sql-export › kick-off… (checks exp-1, exp-2, exp-6) | 3/3 | 3/3 | unsupported | 2/3 |

Reasons are always shown: `unsupported: admin.installPackage` (server folder lacks it),
`unsupported: op:sql-export` (not in CapabilityStatement), `error: admin.load threw` (setup broke, not a spec failure).
