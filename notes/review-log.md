# Review log

Checks for each code change: `bun test src`, `tsc -p .`, and local sof-js runs of hello + fhir-crud and sql-on-fhir. The starting reference results were 2 pass / 17 unsupported and 179 pass / 9 fail, respectively. `notes/where-we-stopped.md` was absent at the starting revision; the design is in `docs/design.md`.

1. **HTTP evidence** — Response cookies were persisted in reports. Redacted credential headers on all three recording paths without changing the responses suites receive (`de27ca7`); regression-tested each path. Rejected renaming the recording helpers: no behavioral benefit.

2. **Fixture imports** — A failed download or unmatched glob could appear successful; missing ids produced PUT requests to `Type/undefined`. Fail explicitly on HTTP errors, empty glob matches and invalid resource identities (c022648). Rejected a streaming import rewrite: no measured bottleneck.

3. **Search pagination** — The resource helper silently returned partial lists after 100 pages and interpreted non-Bundles as empty search results. Require a searchset and fail on pagination loops or a next link beyond the limit (e77e81f). Rejected changing the default page limit without workload evidence.

4. **Readiness** — A hung metadata fetch blocked the entire run past the startup deadline. Bound the probe and retry interval to the deadline and signal cancellation to the adapter (8189871). Rejected adding backoff knobs: they would not bound a stuck request.

5. **Generated test data** — Every test and fixture reset the same counter, producing duplicate ids and patient names. Allocate one independently tagged generator per suite/server cell (71dc454); verified uniqueness across fixture, test and cell boundaries. Rejected adding new resource factories without a suite needing them.

6. **Read-only evidence** — A write after the 200th recorded exchange escaped detection, as did a POST with `/_search` only in its query. Audit the requested method and path at dispatch, independent of report truncation and fixture setup (3694ae9). Rejected lifting the trace cap: larger reports do not enforce the contract.

7. **Run selection** — Unknown server names silently narrowed a requested matrix or yielded a successful empty run. Validate every requested server and both matrix axes before planning (1592ad2); covered mixed valid/invalid targets and recorded failure state. Rejected fuzzy server-name matching: exact target selection is safer.

8. **Native timeouts** — Timed-out tests could continue sending requests while later tests ran. Pass a combined caller/test signal to each adapter request and reject new calls after expiration (84946a3). Rejected trying to terminate arbitrary in-process JavaScript: cancellation is enforced at the request boundary.

9. **Run evidence isolation** — Reusing a run id truncated the event log while appending results to the old run. Atomically claim a new directory, validate the id as one path component and add a random suffix to generated ids (c9d757a). Rejected auto-deleting previous reports: evidence must survive collisions.

10. **Adapter and CLI contracts** — Cross-checked the new read-only audit against the minimal adapter interface: adapters need not expose a base URL. Support relative targets without one (b7a4bd0). A bare `--server` was silently treated as all servers; reject missing option values before discovery (9f80184). Rejected requiring every adapter to publish a base field: that would break a supported interface. Final checks: 18 unit tests passed, typecheck clean, hello + CRUD 2 pass / 17 unsupported, SQL on FHIR 179 pass / 9 fail.
