# Suite package

A suite is a folder with a `package.json` that has a `"fhirtone"` key, and a `cases/` folder with test files.

```
suites/fhir-r4/
  package.json        ← npm package; "fhirtone" key describes the suite
  cases/
    crud.ts           ← a case: tests in the native format (defineCase)
    search.ts
    transaction.ts
  data/               ← optional files for ctx.file(): ndjson, json, csv …
  README.md
```

Ids:

| What  | Id comes from                                  | Example             |
|-------|------------------------------------------------|---------------------|
| suite | `name` in package.json, without the npm scope  | `@fhirtone/fhir-r4` → `fhir-r4` |
| case  | file name in `cases/`, no `.ts`                | `crud`              |
| test  | key in the case's `tests` map                  | `read`              |
| full  | `suite/case/test`                              | `fhir-r4/crud/read` |

The folder name must equal the suite id, so a suite is found the same way on disk and by name.
Ids are `[a-z0-9][a-z0-9-]*`.

## package.json

Reuse what package.json already has; the `"fhirtone"` key holds only what npm has no field for.

```json
{
  "name": "@fhirtone/fhir-r4",
  "version": "1.0.0",
  "description": "FHIR R4 RESTful API: CRUD, search, transaction",
  "keywords": ["fhirtone-suite", "core", "rest"],
  "license": "Apache-2.0",
  "repository": "github:HealthSamurai/fhirtone",
  "homepage": "https://github.com/HealthSamurai/fhirtone/tree/main/suites/fhir-r4",
  "author": "Health Samurai",
  "type": "module",
  "peerDependencies": { "fhirtone": "*" },
  "fhirtone": {
    "title": "FHIR Core R4",
    "spec": { "canonical": "http://hl7.org/fhir/R4", "version": "4.0.1" },
    "cases": ["crud", "search", "transaction"]
  }
}
```

### Standard fields fhirtone reads

| Field          | Used as |
|----------------|---------|
| `name`         | suite id (scope dropped) |
| `version`      | suite version (semver). Stored on every result cell. Bump when tests change. |
| `description`  | one-line summary in the UI and the registry |
| `keywords`     | tags for filtering (`core`, `rest`, `search`, …). `fhirtone-suite` marks the package as a suite on npm. |
| `license`, `repository`, `homepage`, `author` | shown in the registry and on the suite page |
| `dependencies` | libraries the cases import; installed with `bun install` like any package |
| `peerDependencies.fhirtone` | fhirtone versions the suite works with |

### The `"fhirtone"` key

Only data, no code: the UI, the registry and other tools read it without running anything.
A package.json with this key is a suite.

| Key         | Type                                     | Required | Meaning |
|-------------|------------------------------------------|----------|---------|
| `title`     | string                                   | no       | Short display name for the matrix row: "FHIR Core R4", "SQL on FHIR". Default: the suite id. |
| `spec`      | `{ canonical: string, version: string }` | no       | The specification the suite checks. `canonical` is a URL (page or IG), `version` its version. Case `spec` paths resolve against `canonical`. No `spec` = a fhirtone self-check suite. |
| `cases`     | string[]                                 | no       | Case ids in display and run order. Default: every `cases/*.ts`, sorted by name. A file in `cases/` that is not listed is an error (no silently ignored tests). |
| `packages`  | string[]                                 | no       | FHIR packages the server must have, `"hl7.fhir.us.core@6.1.0"`. Installed once per server before the suite (planned). |
| `timeoutMs` | number                                   | no       | Default test timeout for every case. Default 30000. |

Anything else under `"fhirtone"` is an error, so a typo does not pass silently.

## A case file

`cases/<id>.ts` exports `defineCase(...)`: the same fields a native suite has today, minus `version`, which moves to
`package.json`.

```ts
import { defineCase } from "fhirtone";

export default defineCase({
  title: "Create / read / update / delete / history",
  spec: "http.html",                        // relative to fhirtone.spec.canonical, or a full URL
  fixtures: { patient: { resources: { pt: { resourceType: "Patient", active: true } } } },
  tests: {
    read: {
      title: "[3.1.0.2] read returns the same Patient",
      features: ["interaction:Patient.read"], fixtures: ["patient"], readOnly: true,
      async test(ctx) {
        const { pt } = ctx.fixtures.patient;
        ctx.match(await ctx.server.read("Patient", pt.id), { status: 200, body: { id: pt.id } });
      },
    },
  },
});
```

| Case field | Meaning |
|------------|---------|
| `title`    | required; shown when the suite row is expanded |
| `spec`     | page or anchor of the spec this case covers |
| `fixtures`, `data`, `cleanup`, `config` | as in [testsuite.md](testsuite.md). A fixture lives for one case on one server. |
| `tests`    | required; map of test id → test (see [testsuite.md](testsuite.md)) |

`ctx.file("data/x.ndjson")` reads relative to the suite folder, so cases share data files.

## Results and the UI

- A result is `{ suite, case, server, test, status, … }`.
- A matrix cell is suite × server: the sum over all its cases.
- Expanding a suite shows one row per case; expanding a case shows its tests.

## Generating a suite: `fhirtone new`

```sh
fhirtone new suite fhir-r4 --title "FHIR Core R4" --spec http://hl7.org/fhir/R4 --spec-version 4.0.1
fhirtone new case fhir-r4 crud --title "Create / read / update / delete / history"
```

- `new suite <id>` creates `suites/<id>/` (or `fhirtone/suites/<id>/` when the repo has a `fhirtone/` folder) with
  `package.json`, `cases/`, and `README.md`. Refuses if the folder exists.
- `new case <suite> <id>` creates `cases/<id>.ts` with one sample test and appends `<id>` to `fhirtone.cases`.
- Both print the files they wrote. `fhirtone plan <suite>` right after shows the new tests.
