# fhirtone — design

fhirtone runs conformance test suites against FHIR servers and shows the results as one matrix:
tests × servers. This document describes how a suite is written and how the runner executes it.
The server side (the `FHIRServer` class, lifecycle, `truncate`, `import`) is in [server.md](server.md).

Status: the native suite format, fixtures, `ctx.match`, automatic cleanup and `ctx.gen` are implemented
(`src/suite.ts`, `src/frameworks/native.ts`, `src/match.ts`, `src/gen.ts`; example `suites/fhir-crud/suite.ts`).
The `features` syntax in §6 is a proposal; only its first part works today. §10 lists what is still open.

## 1. Goals

- **A test is data plus one function.** A suite is a plain exported object. The runner reads it without any
  server: titles, ids, features and fixtures are known before the run, so the plan, the report rows and the
  UI exist up front.
- **One parameter.** Everything a test needs comes in `ctx`: the server, assertions, its fixtures, helpers.
  No globals, no preload, no injected variables, no shared `let` between tests.
- **Data is prepared, not passed along.** Tests never hand results to each other. Shared data comes from
  fixtures, which are declared, run once per server, and can be plain data.
- **Honest statuses.** "The server does it wrong" (fail), "the server does not claim it" (unsupported) and
  "we could not even prepare the test" (error) are different results.
- **Every result explains itself.** Each test keeps its HTTP calls (including the fixture calls that
  prepared its data), the mismatch list and the line in the suite file.
- **Aligned with FHIR.** What a test needs is written in terms of CapabilityStatement and canonical URLs,
  so a suite can be compared with a server's CapabilityStatement or with an IG's requirements.

## 2. A suite

`suites/<id>/suite.ts` exports a `TestSuite`:

```ts
import type { TestSuite } from "fhirtone";

export default {
  title: "FHIR R4 RESTful API — create / read / update / delete / history",
  spec: { canonical: "http://hl7.org/fhir/R4/http.html", version: "4.0.1" },
  cleanup: true,                       // default; see §7
  fixtures: { /* key → FixtureDef, §4 */ },
  tests:    { /* id → TestDef, §3 */ },
} satisfies TestSuite;
```

- `tests` is **one flat level**. There are no groups. The key is the test id: stable, used in the report,
  in the UI URL and on the command line. Report order is key order.
- A suite is found by convention (`suites/<id>/suite.ts`, or `fhirtone/suites/<id>/suite.ts` in any
  source repo). A `suite.ts` that exports `tests` as an object is a native suite; anything else is the
  legacy `bun test` framework, which will be removed once all suites are moved.

## 3. A test

```ts
read: {
  title: "[http-read] read returns 200 and the same content",
  features: ["interaction:Patient.read"],
  fixtures: ["patient"],
  test: async ctx => {
    const { pt } = ctx.fixtures.patient;
    const r = await ctx.server.read("Patient", pt.id);
    ctx.match(r, { status: 200, body: { id: pt.id, name: [{ family: "CrudRead" }] } });
  },
},
```

| field | meaning |
|---|---|
| `title` | Shown in the report. `[anchor]` in it links the test to a requirement in the spec. |
| `features` | What the server must declare (§6). Not declared → `unsupported`; the test does not run. |
| `fixtures` | Keys of fixtures this test needs (§4); they arrive in `ctx.fixtures.<key>`. |
| `after` | Ids of tests that must run first, whatever their result. Order only; nothing is passed. Rare. |
| `spec`, `tags` | Free metadata for the report and filters. |
| `timeoutMs` | Default 30 s. |
| `test(ctx)` | The check. Its return value is ignored. |

A test that needs its own fresh resource creates it inside the test (`ctx.server.create(ctx.gen.patient())`).
A resource that several tests read belongs in a fixture.

## 4. Fixtures

A fixture prepares data once per server, the first time a test asks for it. Every test that lists it gets
the same value. One level only: fixtures live in the suite next to the tests; a fixture may list other
fixtures it builds on.

```ts
fixtures: {
  "empty-patients": { truncate: ["Patient"] },

  chart: {
    resources: {
      pt:  { resourceType: "Patient", name: [{ family: "Chart" }], gender: "male" },
      enc: { resourceType: "Encounter", status: "finished", class: {…}, subject: { reference: "@pt" } },
      hr:  { resourceType: "Observation", status: "final", code: { text: "heart rate" },
             subject: { reference: "@pt" }, encounter: { reference: "@enc" } },
    },
  },

  versioned: {
    resources: { v1: { resourceType: "Patient", gender: "female" } },
    setup: async ctx => {
      const v1 = ctx.resources.v1;
      const v2 = ctx.ok(await ctx.server.update({ ...v1, gender: "male" }));
      return { v1, v2 };
    },
  },
},
```

Steps, in this order, each optional:

1. `truncate: [types]` — `server.truncate(types)`: delete all resources of these types.
2. `resources: { key: resource }` — create them in key order. A reference `"@key"` is replaced by
   `"Type/<id the server gave>"` of an earlier resource. The value of the fixture is the created resources
   by key, as the server returned them (with `id` and `meta`).
3. `setup(ctx)` — any code. It sees the created resources in `ctx.resources`. If it returns something,
   that is the value of the fixture; otherwise the created resources are.

A fixture may also have `features` (not declared → its tests are `unsupported`) and `fixtures`.

If a fixture fails, each test that needs it ends as `error` with the reason `fixture <key>: …` and the
fixture's HTTP calls. The fixture is not retried for the next test.

## 5. `ctx`

| key | what |
|---|---|
| `server` | The server under test (`FHIRServer`, see server.md): exact interactions `read/vread/create/update/patch/delete/search/history/transaction/batch/operation/capabilities/request`, each returning `{ status, headers, body, text }` and never throwing on a non-2xx answer. Every call is recorded for this test. |
| `match(actual, pattern)` | Partial match in the style of Aidbox Matcho (below). Fails with every mismatch listed. |
| `expect` | bun's `expect`, for anything `match` does not express. Snapshots and `expect.assertions()` are not supported outside `bun test`. |
| `fixtures` | Values of the fixtures listed in the test. |
| `ok(r)` | Body of a 2xx response; otherwise a `SetupError` → the test is `error`, not `fail`. Use it for steps that prepare a check, not for the check itself. |
| `unsupported(why)` | End as `unsupported` (for what CapabilityStatement cannot tell, found at run time). |
| `eventually(fn, { timeoutMs, everyMs })` | Retry until `fn` stops throwing: for async servers (indexing, `$export`). |
| `gen` | Test data generators (below). |
| `data(file)` | Resources from an NDJSON file in the suite folder. |
| `log(msg, value)` | A note in the report. |
| `signal` | Aborted when the test times out; pass it to long waits. |

### `ctx.match` — Matcho

`match(actual, pattern)` checks that `actual` contains `pattern`:

| pattern | matches |
|---|---|
| scalar | equal |
| `{ a: p }` | `actual.a` matches `p`; other keys are ignored. On a response, `headers` is looked up case-insensitively. |
| `[p1, p2]` | the array starts with items matching `p1`, `p2` |
| `"#regex"` | string matches the regex |
| `"present?"` / `"nil?"` / `"not-blank?"` | not null / null / non-empty string |
| `{ $enum: [..] }` | one of the values |
| `{ $one-of: [p1, p2] }` | one of the patterns |
| `{ $contains: p }` / `{ $every: p }` | some item / every item matches |
| `{ $not: p }` | does not match |
| `{ $length: n }` | array or string length |
| `v => boolean` | custom predicate |

Failure message:

```
match: 2 mismatches
  status: expected one of [400,422], got 201
  body.resourceType: expected "OperationOutcome", got "Patient"
```

### `ctx.gen`

`ctx.gen.patient({ gender: "male" })` returns a valid resource; given fields override the defaults.
Also `observation({ subject })`, `encounter`, `organization`, `practitioner`, `resource(type, over)`,
`transaction([resources])` (POST entries with `urn:uuid` full URLs) and `uid(prefix)`. Generated names
carry a per-run, per-server tag. Generators only build resources; they never call the server.

Generators are a library, not part of the runner: they will move to their own module (per FHIR version
and per IG, e.g. a US Core generator) and suites will import the ones they need.

## 6. Features: what a test needs from the server

A feature is checked against the server's CapabilityStatement before the test runs.

### Syntax

```
feature := kind ":" [Type "."] ref ["=" value]
ref     := short code | canonical URL ("|version" allowed)
```

| kind | example | checked in CapabilityStatement (`rest.mode = server` only) |
|---|---|---|
| `interaction` | `interaction:Patient.create`, `interaction:transaction` | `rest.resource[type].interaction.code`; without a type `rest.interaction.code`. Codes from `http://hl7.org/fhir/restful-interaction`. |
| `search` | `search:Patient.family`, `search:Patient.<SearchParameter canonical>` | `searchParam` of the type or of `rest`: `definition` equals the canonical, or derives from it, or (no definition) `name` equals the code. Short names are resolved to canonicals through the spec package of the suite. |
| `op` | `op:Patient.$validate`, `op:$export`, `op:<OperationDefinition canonical>` | `operation` of the type or of `rest`: `definition` equals the canonical, or `name` without `$` equals the code. |
| `profile` | `profile:Patient.<StructureDefinition canonical>` | `supportedProfile` / `profile` of the type. |
| `caps` | `caps:Patient.conditionalCreate`, `caps:Patient.versioning=versioned-update` | the element under `rest.resource[type]` (or top level): true / a code other than `not-supported`; with a value, equal or implied (`versioned-update` ⊇ `versioned`, `multiple` ⊇ `single`). |
| `instantiates`, `ig` | `instantiates:<CapabilityStatement canonical>` | `instantiates` / `implementationGuide`. |
| `feature` | `feature:<FeatureDefinition canonical>=true` | the `feature` extension (HL7 Application Feature Framework), or `$feature-query` when the server has it. |

The canonical for a short name is not always obvious: `Patient.family` is
`http://hl7.org/fhir/SearchParameter/individual-family`, and US Core servers declare a derived
`us-core-patient-family`. That is why short names stay and the runner resolves them; the report shows
the resolved canonical.

### Three answers

| answer | when | result |
|---|---|---|
| yes | declared | the test runs |
| no | not declared for interactions, search parameters, operations, profiles; or a flag declared `false` / `not-supported` | `unsupported` |
| not declared | a trial-use flag (`updateCreate`, `readHistory`, `conditional*`, …) is absent — many servers just omit them | the test runs; the report notes "not declared" |

### What CapabilityStatement cannot say

Search modifiers, chaining, `_summary`, `Prefer`, `If-Match` behaviour and the like. Two ways:

- the test finds out at run time and calls `ctx.unsupported(why)`;
- fhirtone defines its own FeatureDefinitions with canonical URLs (in the Feature Framework's model);
  a server declares them with the `feature` extension, or the fhirtone server class answers for it.

### A suite as a CapabilityStatement

The per-test `features` are the source. From them:

1. `fhirtone caps <suite>` builds a CapabilityStatement `kind = requirements` (union of all test
   features) — a published, canonical statement of what the suite tests.
2. Comparing it with the server's CapabilityStatement (`kind = instance`) uses the same check as above:
   per item yes / no / not declared.
3. An IG's CapabilityStatement (e.g. `us-core-server`, with SHALL/SHOULD expectations) can be loaded the
   same way to show which SHALL items no test covers.

Precedent: `TestScript.metadata.capability.capabilities`, the `$implements` operation, US Core's
requirements statements.

## 7. Cleanup

The runner records every resource the suite created on a server: a `201` with `Location`, and `201`
entries of transaction responses — from tests and fixtures alike. When the suite is done on that server it
deletes them, newest first (references point backwards, so this order works). `cleanup: false` on the
suite turns it off. The run log says how many were deleted and how many could not be.

`truncate` in a fixture is the other tool: a fixture that needs a known-empty type (to count history,
to check `_total`) truncates it explicitly. It should only be used on servers fhirtone owns (started by
it, or marked disposable in the server config); on a shared server such tests should be `unsupported`.

## 8. How the runner executes a suite

Per server, in the runner process, one test at a time, in key order:

1. `after` tests first (whatever their result).
2. `features` of the test → `unsupported` if not met. A feature string that does not parse is an
   authoring error → `error`.
3. Fixtures of the test, each set up once per server (memoized), with their own features and fixtures.
   A fixture that is `unsupported` makes the test `unsupported`; one that failed makes it `error`.
4. `test(ctx)` with a timeout.
5. Result: thrown `Unsupported` → `unsupported`; `SetupError` (from `ctx.ok`) → `error`; any other
   throw (failed `match`/`expect`) → `fail`; otherwise `pass`.
6. After all tests: cleanup (§7).

Each result carries: status, reason, message (mismatches, cleaned stack), the HTTP calls (fixture calls
first, marked `fixture <key>`), duration and the line of the test in `suite.ts`.

Statuses:

| status | meaning |
|---|---|
| `pass` | the check held |
| `fail` | the server answered, the check did not hold |
| `unsupported` | the server does not declare what the test needs |
| `error` | the test could not be prepared (fixture or setup step failed, timeout, bad suite) |
| `skip` | not run (filtered out) |

## 9. Report and UI

Rows are tests (title, anchors), columns are servers. A cell opens the test: its source, the mismatch
list and every HTTP call. Results are stored in SQLite and as files (`out` in `fhirtone.config.ts`);
the UI (`src/ui/server.ts`) shows runs, live progress and the matrix.

## 10. Open questions and next steps

1. **Features (§6)**: implement the syntax and the three answers; fix today's bugs — `op:` only looks at
   system-level operations and does not strip `$`; `rest` entries with `mode = client` are read too;
   the hard-coded `_count/_id/_sort/_elements` exception goes away with "not declared".
2. **Table tests.** fhir262 and search have hundreds of cases from tables. Proposal: a helper that turns
   rows into ordinary flat tests with stable ids from the row, not the row index:
   `tests: { ...cases("interval", rows, { key: r => r.caseId, title: r => …, test: r => ctx => … }) }`.
3. **One test at a time.** `fhirtone run fhir-crud#read --server hapi` runs one test with its fixtures;
   `fhirtone plan fhir-crud#read` shows what it would set up.
4. **Parallelism.** Today one test at a time per server. Servers could run in parallel first; tests in
   parallel only for tests without `truncate` fixtures.
5. **Timeouts** stop waiting but cannot stop the test's code; `ctx.signal` should be passed to every
   server call so a timed-out test stops sending requests.
6. **Typed fixtures.** `ctx.fixtures` is `any` today; a typed helper (`defineSuite`) could infer the value
   types from `fixtures`.
7. **`ctx.gen` as a library** (§5), with reproducible values from a run seed.
8. **Move the rest**: fhir-search and the fhir262 suites to the native format; the other servers to
   `FHIRServer` classes; then delete the `bun test` framework and the preload.
