# smoke — fhirtone's own checks

Not a spec suite: quick checks that a server and fhirtone talk to each other.

| Case | What |
|------|------|
| [hello](cases/hello.ts) | the server answers `GET /metadata` with a CapabilityStatement — the first example of [docs/design.md](../../docs/design.md) |
| [import](cases/import.ts) | a fixture imports [data/import.ndjson](data/import.ndjson): ids and references are kept |

    bun src/cli.ts run smoke --server aidbox,hapi
