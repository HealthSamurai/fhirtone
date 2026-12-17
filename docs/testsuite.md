# Native test cases

Each [suite package](suite-package.md) has a `package.json` and one or more files under `cases/`. A native file exports `defineCase` with a flat map of independent tests. For example, `suites/fhir-r4/cases/crud.ts` defines [`crud/read`](../suites/fhir-r4/cases/crud.ts):

```ts
// suite.ts — the SDK's REST helpers on ctx.fns: get, post, put, patch, delete, matchGet, matchPost, …
import { defineFns, rest } from "fhirtone";
export const suite = defineFns({ ...rest });

// cases/crud.ts
import { suite } from "../suite";

export default suite.defineCase({
  title: "FHIR R4 read",
  spec: "http.html",
  quote: "FHIR is described as a 'RESTful' specification based on common industry level use of the term REST.",
  fixtures: { patient: { resources: { pt: { resourceType: "Patient", active: true } } } },
  tests: {
    // ---- 3.1.0.2 read
    read: {
      title: "[3.1.0.2] read returns the same Patient", spec: "http.html#read",
      quote: "The read interaction accesses the current contents of a resource.",
      features: ["interaction:Patient.read"], fixtures: ["patient"], readOnly: true,
      async test(ctx) {
        const { pt } = ctx.fixtures.patient;
        await ctx.fns.matchGet({ path: `Patient/${pt.id}` }, { status: 200, body: { id: pt.id } });
      },
    },
  },
});
```

## Case and test fields

| Case field | Meaning |
|---|---|
| `title`, `tests` | Required display name and map of stable test ids to definitions. Default order is key order. |
| `spec` | Optional spec page or anchor, relative to `fhirtone.spec.canonical` in `package.json`, or a full URL. Set the suite version in `package.json`, not here. |
| `quote` | Optional: what the spec page says the case covers, in its own words. Shown under the case row on the results page. |
| `fixtures`, `cleanup` | Named, lazy server-side setup; normally clean up tracked writes at case end (see below). |
| `data` | Plain inputs and expected values. Not sent to the server. |
| `config.json` | Default `true`: `ctx.server.fetch` exposes parsed JSON (or `null`) as `r.body`; `text()` and `json()` remain available. Set `false` for a normal response stream. |
| `config.safe` | Extra read-only POST URL patterns (`RegExp[]`). |

| Test field | Meaning |
|---|---|
| `title`, `test(ctx)` | Required description and sync/async check. Return normally to pass; a returned value is not passed to another test. |
| `spec`, `tags` | Optional requirement link (e.g. `http.html#trules`), resolved against `fhirtone.spec.canonical` (a case-level `spec` is the default); `fhirtone plan` prints it as `rule:` and every result stores the full URL as `spec`. `tags` are string labels. Report anchors come from **title**, not these fields: `[3.1.0.11.2]` or `[search-result]` (dotted number or hyphenated key); `[read]` is not an anchor. Multiple anchors are allowed. |
| `quote` | Optional: the spec's own words for the rule, copied as written (a sentence or two, not a paraphrase). Shown under the spec link on the web page; `fhirtone plan` prints it as `says:`. |
| `level` | Optional: `"SHALL"`, `"SHOULD"` or `"MAY"` — how strong the rule is in the spec. Shown before the title on the web page and by `fhirtone plan`. |
| `features`, `fixtures` | Required capabilities and names of fixtures to prepare. Both optional. |
| `data` | Shallow overlay on case `data`: a same-named test field replaces the whole case field. Fixture setup sees only case data. |
| `after` | Array of local test keys from the same case to execute first, even if not selected for reporting. Order only: a predecessor's failure does not block the test. |
| `readOnly`, `timeoutMs` | Optional write audit and test deadline (defaults to the package’s `fhirtone.timeoutMs` or 30,000 ms, excluding fixture setup). |

For example, the [transaction case](../suites/fhir-r4/cases/transaction.ts) cites the R4 transaction rules with `spec: http + "trules"` and anchors such as `[3.1.0.11.2]` in test titles. A bun:test package uses `cases/<id>.test.ts` instead; don't mix the two formats in one package.

## Capability gates

Each string in `features` is a requirement, not an assertion. REST checks use `rest` blocks with `mode: "server"` or an omitted mode. The grammar is `kind:[Type.]ref[=value]`. Only `caps` and `feature` parse `=value`. For example, [search](../suites/fhir-r4/cases/search.ts) requires `interaction:Patient.search-type` and `search:Patient.family` to test family-name search.

| Kind and example | Lookup in the CapabilityStatement |
|---|---|
| `interaction:Patient.read`, `interaction:transaction` | Type's `rest.resource.interaction.code`, or system `rest.interaction.code`. Type and system codes are validated separately. |
| `search:Patient.family` | Type or rest-level `searchParam.name` (or `.definition` for a canonical URL). `_include` / `_revinclude` can also be advertised by `searchInclude` / `searchRevInclude`. |
| `op:Patient.$validate` | Match operation name (with/without `$`) or definition URL. A rest-level operation counts for any type; an unqualified operation can also match any resource. |
| `profile:Patient.<canonical>` | Type's `profile` or `supportedProfile`. Canonical comparisons ignore the version suffix (e.g. `url\|4.0.1`). |
| `caps:Patient.conditionalCreate`, `caps:Patient.versioning=versioned-update` | Resource flag or policy: `versioning`, `readHistory`, `updateCreate`, `conditionalCreate`, `conditionalUpdate`, `conditionalRead`, `conditionalDelete`, `referencePolicy`. With a value, compare it (membership for arrays); without one, require support, not `false`, `no-version`, `not-supported`, or an empty list. |
| `instantiates:<canonical>` | Top-level `instantiates` or `implementationGuide`. |
| `feature:<canonical>=true` | HL7 `…/StructureDefinition/feature` extension anywhere in the statement: match its `definition` canonical/URI and `value` sub-extension. Default wanted value is `true`. |

A definite **no** gives `unsupported`. An omitted optional flag, common result parameter (e.g. `_count`), or application feature is **undeclared**: the test runs; a test-level gate adds a note. Invalid kinds, interaction codes or flag values are setup errors. A bare name like `restart` or `sof.sql` checks that the adapter member exists, not `/metadata`. A need with alternatives, `"a or b"`, is met when any one of them is: `op:sql-run or viewRun` runs on a server that declares `$sql-run` or whose adapter has `viewRun`.

## Fixtures and cleanup

A fixture runs once on first use **per case × server**. Both success and failure are cached. Its optional `title` describes it; `features` gates it; `fixtures` lists other fixtures whose values it needs. Then, in order:

1. `truncate: ["Observation", "Patient"]` removes **all** resources of those types. Put dependents first. Use only a disposable server.
2. `import: ["data/import.ndjson"]` loads resources with stable `resourceType` and `id`. The [import smoke test](../suites/smoke/cases/import.ts) then reads a Patient pointing to `Organization/fhirtone-import-owner`. Local paths/globs are suite-relative. HTTP(S) URLs name individual files. `git+https://host/repo.git#ref:path/*.ndjson` or `git+file:///absolute/repo#ref:path.ndjson` reads a cached git snapshot; pin a commit for reproducibility. Globs expand in sorted order; an unmatched input is an error.
3. `resources: { pt: {...}, obs: {...} }` creates resources in key order. In the same fixture, `{ reference: "@pt" }` becomes the actual `Patient/<id>`. Missing/forward references are errors. These resources have server-assigned ids, unlike import.
4. `setup(ctx)` runs arbitrary preparation. **Only here** `ctx.resources` is the map created in step 3. Return a value for dependent tests; returning `undefined` (or omitting `setup`) exposes the map instead. Each fixture invocation has its own 60 s deadline.

```ts
// From the R4 CRUD case: compare reads of old and new Patient versions.
versioned: {
  resources: { v1: { resourceType: "Patient", gender: "female" } },
  setup: async ctx => {
    const v1 = ctx.resources.v1;
    const v2 = ctx.ok(await ctx.fns.put({
      path: `Patient/${v1.id}`,
      headers: { Prefer: "return=representation" },
      body: { ...v1, gender: "male" },
    }));
    return { v1, v2 }; // tests requesting "versioned" see ctx.fixtures.versioned.v1/v2
  },
},
```

Cleanup is best effort, **not rollback**. The runner tracks `201` + `Location`, created entries with locations in recorded POST bundle responses, and committed import writes. At case end it calls `cleanupResource` once per distinct id in reverse write order. An import that updated an existing id can therefore **delete** that resource; it cannot restore its original contents. `cleanup: false` disables this pass; `FHIRTONE_KEEP=1` also keeps managed servers. Neither prevents an explicit truncate.

## Read-only tests

The runner audits requests through the test's `ctx.server.fetch`, including helpers built on it. GET, HEAD, OPTIONS and POST to a pathname ending in `/_search` are safe. Other POSTs need a matching `config.safe` expression on the URL (e.g. [SQL on FHIR](../suites/sql-on-fhir/cases/run.ts): `safe: [/\/\$sql-run(\?|$)/]`). A write is **not prevented**: the first attempted write turns an otherwise passing `readOnly: true` test into a failure. Fixture requests are outside this audit. It is not a sandbox or a switch for parallel execution.

## Readable tests, test data and `ctx.test`

A test reads top to bottom as the HTTP exchange it checks: the request as it goes over the wire (method, path,
headers, body inline), then the whole expected answer in one `ctx.match`. Inline the resources, the query and the
expected values, even when a neighbouring test repeats them; write every test out in full, no tables of rows, no
loops or `cases()` that make tests. Every test and case has `spec` (page#anchor, relative to the suite's
`fhirtone.spec.canonical`) and `quote` (the spec's own words, verbatim; a list for several). Tests follow the spec
page's chapters, a `// ---- 3.1.0.2 read` comment opening each section.

Requests go through the SDK's REST helpers, put on `ctx.fns` by the suite's `suite.ts`:

```ts
// suite.ts
import { defineFns, rest } from "fhirtone";
export const suite = defineFns({ ...rest });          // get, post, put, patch, delete — plus the suite's own helpers
```

`ctx.fns.get({ path, query?, headers? })`, `post({ path, headers?, body })`, `put(…)`, `patch(…)`,
`delete({ path, headers? })` take one request object (named fields, no positional arguments) and send through `ctx.server.fetch` (recorded, auth added,
Accept/Content-Type `application/fhir+json` unless given) and return `{ status, headers, text, body }`, `body`
parsed by Content-Type (json, ndjson → rows, csv → row objects, empty → null). They never assert or throw on
4xx/5xx. Use them in tests instead of `ctx.server.read/create/…`, which hide method and path; those stay for fixtures.
Rows whose order the spec leaves open: `ctx.is.unordered([...])`.
A test that is one request and one check uses the `match*` form — the same request object, then the expected answer
as a second object; it matches, fails the test on a mismatch and returns the answer:

```ts
await ctx.fns.matchPost(
  { path: "Patient", headers: { Prefer: "return=minimal" }, body: { resourceType: "Patient", gender: "female" } },
  { status: 201, headers: { location: /Patient\// } },
);
```


```ts
"run-resource": {
  title: "[run-2] resource: the ViewDefinition runs over inline resources, not server data",
  features: ["op:sql-run"], readOnly: true,
  test: async ctx => {
    const r = await ctx.fns.post({ path: "$sql-run", body: {
      resourceType: "Parameters",
      parameter: [
        { name: "subjectResource", resource: { resourceType: "ViewDefinition", status: "active", resource: "Patient", select: [{ column: [{ name: "id", path: "id" }] }] } },
        { name: "resource", resource: { resourceType: "Patient", id: "inline-1" } },
        { name: "resource", resource: { resourceType: "Patient", id: "inline-2" } },
        { name: "_format", valueCode: "json" },
      ],
    } });
    ctx.match(r, { status: 200, body: ctx.is.unordered([{ id: "inline-1" }, { id: "inline-2" }]) });
  },
},
```

`data` holds plain JSON inputs (no functions, RegExp or Date) for a test file that is generated from data (e.g.
`suites/sql-on-fhir/engine/generate.ts`, which writes the view and resources into `data` and the expected rows into
the body). The test reads it as `ctx.test.data`; `ctx.data` is the same data merged over the suite's `data`. The web
page shows each key, and a key read in the code (`ctx.test.data.view`, or destructured) opens its value in a popover.

`ctx.test` is the running test as declared, read-only: `id` (as in reports, `engine/basic.basic-attribute`), `title`,
`spec`, `features`, `tags`, `fixtures`, `readOnly`, `after`, `timeoutMs` and `data`. Fixture setup has no `ctx.test`.

## The context

| Member | Use |
|---|---|
| `server` | Recorded [server client](server.md). `fetch`, `request`, `capabilities`, CRUD, `vread`, search, history, transaction/batch and operations. Interaction methods **return** non-2xx responses; use these to test error behavior. `server.resources.*` helpers return resources or throw; they are not the fixture's `ctx.resources`. |
| `match(actual, pattern)`, `is`, `expect` | [Partial matching and predicates](match.md); Bun's `expect` for other assertions. |
| `ok(response)` | Require 2xx **and** non-null parsed body for preparation; otherwise throw `SetupError`. Don't use for a valid empty DELETE response. |
| `unsupported(reason)` | End the test as unsupported; use when a prerequisite cannot be determined from metadata. |
| `eventually(fn, { timeoutMs?, everyMs? }?)` | Retry a throwing async check, by default for 10 s at 500 ms intervals; return its value on success or rethrow the last error. Returning `false` is not a retry. The overall test deadline still applies. |
| `receiver({ status? }?)` | A fresh HTTP endpoint for calls from the server under test (subscription notifications): give the server `url`, read with `next()`, `wait(fn)`, `none({ forMs })`; `received` lists all. Open until the test ends; each incoming request is recorded as evidence. The server reaches it as `host.docker.internal`; `FHIRTONE_RECEIVER_URL` (a tunnel) and `FHIRTONE_RECEIVER_PORT` override. |
| `gen` | Test data builders, see [Generators](#generators). |
| `fixtures`, `resources`, `data` | Requested fixture results by name; newly created map **in fixture setup only**; plain case/test inputs, respectively. |
| `test` | The running test as declared, read-only: `id`, `title`, `spec`, `features`, `tags`, `fixtures`, `readOnly`, `after`, `timeoutMs`, and its own `data`. Tests only. |
| `file(path)` | Read relative to the suite: `.ndjson` → array of nonblank parsed lines, `.json` → parsed value, else text. No import or HTTP write. |
| `log(message, value?)`, `signal` | Add a test report note (optional value is JSON-stringified); deadline abort signal, combined with explicit signals for test requests. JS itself is not killed: pass `signal` to other cancellable work. |

For example, poll an asynchronous job as in SQL on FHIR: `await ctx.eventually(async () => ctx.match(await ctx.server.fetch(pollUrl), { status: 200 }))`. An assertion must throw while the result is not ready.

## Generators

`ctx.gen` builds resource JSON for a test; it sends nothing (pass the result to `ctx.fns.post` or
`ctx.server.resources.create`). Each call returns a new object; generated names come from `uid`, unique per run,
case and server. Overrides are a **shallow merge**: a field you pass replaces the default field as a whole
(`name: [{ family: "X" }]` drops the default `given`), other defaults stay. Generators make plain, minimal JSON —
not validated against a profile or IG; add what your IG requires yourself.

| Call | Filled in by default | Commonly overridden |
|---|---|---|
| `gen.patient(over?)` | `name` (unique family, given `Test`), `gender: "female"`, `birthDate: "1990-02-03"` | `birthDate`, `gender`, `identifier`, `name` |
| `gen.observation(over?)` | `status: "final"`, LOINC 8867-4 heart rate `code`, `valueQuantity` 72 /min | `subject` (`"Patient/1"` or `{ reference }`), `code`, `value*`, `effectiveDateTime` |
| `gen.encounter(over?)` | `status: "finished"`, `class` AMB | `subject`, `period`, `status` |
| `gen.organization(over?)` | unique `name`, `active: true` | `identifier`, `name` |
| `gen.practitioner(over?)` | `name` (unique family, given `Test`) | `identifier`, `name` |
| `gen.resource(type, over?)` | only `resourceType` | everything — any other type |
| `gen.transaction(resources)` | a transaction Bundle: one POST entry per resource, `urn:uuid:` fullUrls | — |
| `gen.uid(prefix?)` | a unique string such as `Fam<tag>-3` | — |

```ts
// two patients that differ only where the test cares
const a = await ctx.server.resources.create(ctx.gen.patient({ birthDate: "1950-01-01" }));
const b = await ctx.server.resources.create(ctx.gen.patient({ birthDate: "2010-06-15" }));
const obs = ctx.gen.observation({ subject: `Patient/${a.id}`, valueQuantity: { value: 120, unit: "/min" } });
```

## Reading results and selecting tests

| Outcome | What happened |
|---|---|
| `pass` | Test completed normally; read-only audit found no violation. |
| `fail` | Mismatch, Bun assertion, test timeout, write in an otherwise passing read-only test, or other ordinary exception from the test. Investigate the trace before blaming the server. |
| `error` | Setup failed: `ctx.ok`/`SetupError`, invalid feature declaration, broken/missing/timed-out fixture, server startup/metadata or runner failure. |
| `unsupported` | Unmet requirement, unsupported fixture, or explicit `ctx.unsupported(reason)`. |
| Skipped (`skip` in storage) | E.g. a legacy bun:test skip without an unmet `requires` reason. Native tests have no `skip` field. Tests excluded by a selector have **no result**, not a skipped result. |

Select a native case with `suite#case` or a test with `suite#case/test`. Generated tests keep their dot-separated row ids, e.g. `sql-on-fhir#engine/fn_boundary.date-lowboundary`. Results from selected cases share one suite × server cell.

```sh
fhirtone plan 'fhir-r4#crud/read-unknown'                   # all rows of one table; no server
fhirtone run 'fhir-r4#crud/read,crud/vread' --server hapi   # two exact ids
fhirtone caps fhir-r4#transaction                          # requirements for one case
fhirtone caps fhir-r4#search --against hapi                # compare with live declarations
fhirtone caps --against hapi                               # server's own CapabilityStatement
fhirtone caps fhir-r4#search --coverage statement.json     # statement file or URL
```
