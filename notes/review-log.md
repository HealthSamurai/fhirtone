# Review log

Checks for each code change: `bun test src`, `tsc -p .`, and local sof-js runs of hello + fhir-crud and sql-on-fhir. The starting reference results were 2 pass / 17 unsupported and 179 pass / 9 fail, respectively. `notes/where-we-stopped.md` was absent at the starting revision; the design is in `docs/design.md`.

1. **HTTP evidence** — Response cookies were persisted in reports. Redacted credential headers on all three recording paths without changing the responses suites receive (`de27ca7`); regression-tested each path. Rejected renaming the recording helpers: no behavioral benefit.
