# Report UI review

Baseline: [Chrome captures](../docs/report-ui/screenshots/) (`before-results`, `before-test`, `before-runs`, `before-new`, `before-run`). The local store includes six implementations and the 188-test SQL on FHIR suite. `/api/results` returned 209,964 bytes in 19 ms locally. Chrome mounted 753 elements for the default matrix; exposing every test against six servers would require at least 1,128 status cells for SQL on FHIR alone. Column pickers consume the first screen before any evidence appears. Sections, denominators, and unsupported reasons cannot be compared at a glance. `/new` with the local sources config shows empty lists and an enabled Start button; a missing run shows a blank main area. Existing selectors and filters mostly live in memory.

| Page | Data / API | Keep or change |
|---|---|---|
| `/`, `/results` | Latest suite/server cells or explicit run picks; plan, anchors, canonical, compact status summaries (`/api/results`) | Start with section counts, expand one section on demand; preserve picks and filters in the URL. Include unanchored tests under Other. |
| `/test` | One suite/test with exchanges and matching plan (`/api/test`) | Keep cross-server drilldown; request HTTP bodies only here. |
| `/server/:id` | Latest results per suite plus historical cells for this server | Link headers to card; group unsupported reasons and distinguish run scope in history. |
| `/runs`, `/run/:id` | `/api/runs`, `/api/runs/:id`, `/events` | Keep run history and live progress; show useful missing/empty states. |
| `/new` | `/api/catalog`, POST `/api/runs` | Keep registry-based launch and explain local source mode. |
| `file://…/report.html` | Same projection restricted to one stored run; inline compact evidence | Reuse the section renderer and test evidence formatter, no fetch or remote assets. |

Use recorded metadata rather than loading suite source at report time. Pass rate means passes / applicable outcomes (pass, fail, error); unsupported and skipped counts stay separate. Multi-anchor tests count in every cited section, never twice in suite/server totals. Validate outbound links, escape text, bound and redact embedded evidence, tolerate individual bad records. Benchmark collapsed DOM separately from the size of the store.
