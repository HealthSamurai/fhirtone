# Contributing to fhirtone

## Repo layout

```
src/        runner, CLI, FHIRServer base class, matcher, stores, UI and reports
suites/     suite packages (package.json + cases/)
servers/    server wrappers (server.ts + docker-compose + README)
lib/        code shared by suites
registry/   registry entries for suites and servers
docs/       design, server interface, measured server runs, report UI
```

Develop: `bun test src` (unit tests) and `bun run typecheck`.

Build: `bun run build` compiles one executable, `dist/fhirtone` (~90 MB, Bun inside); `bun run build:all` adds
`dist/fhirtone-<os>-<arch>`. The binary needs no `node_modules`: suite and server code still
`import … from "fhirtone"` and the binary resolves it; bun:test suites run because the binary acts as Bun.
Release: push a tag `v<version>` — [.github/workflows/release.yml](.github/workflows/release.yml) builds the
binaries and attaches them to a GitHub release (tags with `-` are pre-releases).
