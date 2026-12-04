# Contributing to fhirtone

## Repo layout

```
src/        runner, CLI, FHIRServer base class, matcher, stores, UI and reports
suites/     suite packages (package.json + cases/)
servers/    server wrappers (server.ts + docker-compose + README)
lib/        code shared by suites
integrations/hyper/   Hyper plugin: agent functions and canvas pages over the CLI (--json)
registry/   registry entries for suites and servers
docs/       design, server interface, measured server runs, report UI
```

Develop: `bun test src` (unit tests) and `bun run typecheck`.

Build: `bun run build` compiles one executable, `dist/fhirtone` (~90 MB, Bun inside); `bun run build:all` adds
`dist/fhirtone-<os>-<arch>`. The binary needs no `node_modules`: suite and server code still
`import … from "fhirtone"` and the binary resolves it; bun:test suites run because the binary acts as Bun.
Release: push a tag `v<version>` — [.github/workflows/release.yml](.github/workflows/release.yml) builds the
binaries and attaches them to a GitHub release (tags with `-` are pre-releases).

## The agent skill

[skills/fhirtone/SKILL.md](skills/fhirtone/SKILL.md) is installed on its own (`npx skills add`, the Claude Code
marketplace in [.claude-plugin/](.claude-plugin/marketplace.json)), so it must not link to files of the repo:
point to `fhirtone docs <topic>` instead. Those topics embed `docs/*.md` into the CLI ([src/docs.ts](src/docs.ts)).
To use the skill from a checkout while editing it:

```sh
ln -s "$PWD/skills/fhirtone" ~/.claude/skills/fhirtone   # Claude Code; Codex: ~/.agents/skills/fhirtone
```

## The Hyper plugin

[integrations/hyper](integrations/hyper) is a Hyper plugin (`package.json` with a `procs` block, one function per
file under `src/fhirtone/`). It calls the CLI with `--json` and never imports fhirtone's code, so a change in the CLI's
JSON answers (`runs`, `results`, `show`, `suites`) must keep the plugin working: its tests run with `bun test src`.
