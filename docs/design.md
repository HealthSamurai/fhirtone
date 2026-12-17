# fhirtone — suite spec, by example

Each section is one example: what the suite author writes, and what happens when it runs.
See the [package format](suite-package.md), [native test reference](testsuite.md), [matcher](match.md) and [server adapter contract](server.md) for the current API.
Working example: `suites/fhir-r4/cases/crud.ts`. Marked **(planned)** = not implemented yet.

The examples here call `ctx.server.read/create/…` to stay short. Real tests write each request as it goes over the
wire with `ctx.fns.get/post/put/delete` (or `matchGet/…`), data inline, one `ctx.match` per answer, `spec` + verbatim
`quote` on every test — see [Readable tests](testsuite.md#readable-tests-test-data-and-ctxtest); `ctx.server.*` is for fixtures and setup.

---

## 1. A one-test case

The [smoke package](../suites/smoke/package.json) lists `hello` and `import` under `fhirtone.cases`. Here is a shortened version of its first case:

```ts
// suites/smoke/cases/hello.ts
import { defineCase } from "fhirtone";

export default defineCase({
  title: "Hello",
  tests: {
    metadata: {
      title: "server returns a CapabilityStatement",
      test: async ctx => {
        const r = await ctx.server.fetch("metadata");
        ctx.match(r, {
          status: 200,
          headers: { "content-type": /fhir\+json/ },
          body: { resourceType: "CapabilityStatement" },
        });
      },
    },
  },
});
```

```
$ fhirtone run smoke#hello --server aidbox,hapi
[aidbox] smoke: 1 pass
[hapi]   smoke: 1 pass
```

`--server` takes an exact comma-separated list. A missing value, an unknown id (even next to a valid
id), or an empty suite/server matrix is an error. Without this option, `run` selects all discovered servers.
Each run claims a new report directory. Generated ids combine a timestamp and random suffix; an explicit
`--run-id` must be a single directory name that does not already exist. Reusing an id never appends to
or overwrites previous evidence.

- Export `defineCase({ ... })` from `suites/<suite>/cases/<case>.ts`. The helper returns the same object and gives callbacks types from the case definition. Nothing is registered. Run `bun run typecheck` to check the native suites, servers and runner together; no live server is needed.
- `tests` is one flat level. The file name and test key form the result id (`hello/metadata`); select it with `smoke#hello/metadata`.
- Titles may cite named requirements (`[exp-6]`, `[http-read]`) or numbered spec sections (`[3.1.0.8]`).
  The runner records all such anchors in the plan and results; they are not test ids or feature gates.
- The test function gets one parameter, `ctx`. Everything comes from it.
- `ctx.server.fetch` is exactly the JS `fetch`: same arguments, a real `Response`. The only differences:
  a relative URL (`"metadata"`, `"Patient/1"`) goes to the server's FHIR base, the server's auth is added,
  `accept: application/fhir+json` is set by default (and `content-type: application/fhir+json` when there
  is a body) — headers you pass win — and the call is recorded for the report.
- `fetch` reads a JSON answer and puts it on the Response as `body`, so one `ctx.match` checks status,
  headers and body together. `r.json()` / `r.text()` still work. `config: { json: false }` on the case
  turns this off: a plain Response, the body is matched after `await r.json()`. Everything else (`ctx.server.read`, `create`, `search`, …) is
  built on top of it — see §2.

## 2. A test that fails

```ts
"prefer-minimal": {
  title: "[http-prefer] return=minimal gives an empty body",
  test: async ctx => {
    const r = await ctx.server.create(ctx.gen.patient(), { headers: { Prefer: "return=minimal" } });
    ctx.match(r, { status: 201, text: "" });
  },
},
```

Report cell for aidbox:

```
✘ fail
match: 2 mismatches
  status: expected 201, got 200
  text: expected "", got "{\"resourceType\":\"Patient\",…"
  at cases/crud.ts:171
HTTP: POST Patient → 200 (12 ms)   [request and response bodies]
```

- `ctx.server.create/read/update/…` are one FHIR request each over `fetch`. They never throw on 4xx/5xx;
  they return a `FHIRResponse<T>` with `status`, `headers`, `text` and parsed `body: T | null`.
  An empty or non-JSON body is `null`, even on a 2xx. Match the response when testing status, headers or body. Use `ctx.ok` (§9) only when preparation needs the parsed body.
  Use `fetch` when the exact HTTP matters (raw body, odd headers, wrong content type).
- `ctx.match` lists every mismatch, not the first one.
- Every HTTP call of the test is kept in the report.

## 3. `ctx.match` patterns

```ts
ctx.match(r, {
  status: { $enum: [200, 204] },                 // one of
  headers: { location: /Patient\/[^/]+/ },       // RegExp; header names case-insensitive
  body: {
    resourceType: "Patient",                     // equal
    id: ctx.is.Id,                               // a predicate from ctx.is
    meta: { versionId: ctx.is.Present, lastUpdated: ctx.is.Instant },
    name: [{ family: ctx.is.String }],           // array starts with an item matching this
    birthDate: ctx.is.Date,
    managingOrganization: { reference: ctx.is.Reference.of("Organization") },
    identifier: ctx.is.contains({ system: "urn:mrn" }),          // some item matches
    telecom: ctx.is.every({ system: ctx.is.String, value: ctx.is.NotBlank }),   // every item matches
    gender: ctx.is.not("unknown"),
    deceasedBoolean: ctx.is.Undefined,           // absent
    extension: ctx.is.length(0),
    multipleBirthInteger: (n: number) => n < 10, // any function is a predicate
  },
});
```

Keys not in the pattern are ignored. Same rules as Aidbox Matcho; the Matcho forms `"#regex"`,
`"present?"`, `"nil?"`, `"not-blank?"`, `{ $every }`, `{ $contains }`, `{ $one-of }`, `{ $not }`, `{ $length }`
work too.

`ctx.is` — ready predicates:

| | |
|---|---|
| JS types | `String`, `Number`, `Boolean`, `Array`, `Object` |
| presence | `Present`, `Nil` (null or undefined), `Null`, `Undefined`, `NotBlank`, `NotEmpty` |
| FHIR primitives (R4 regexes) | `Id`, `Code`, `Uri`, `Url`, `Uuid`, `Date`, `DateTime`, `Instant`, `DateString` (any of the three), `Integer`, `PositiveInt`, `UnsignedInt` |
| FHIR | `Reference`, `Reference.of("Patient")`, `Resource("Patient")`, `OneOf(200, 201)` |
| patterns | `every(p)`, `contains(p)`, `oneOf(p1, p2)`, `not(p)`, `length(n)` — `p` is any pattern |

A mismatch names the predicate: `body.birthDate: expected is.Date, got "03/02/1990"`. Pattern combinators
report the inner mismatch with its path: `body.telecom[1].system: expected is.String, got 5`.
For anything else, `ctx.expect` (bun's expect) is there too.

## 4. A test the server does not declare

```ts
transaction: {
  title: "[http-transaction] transaction Bundle resolves urn:uuid references",
  features: ["interaction:transaction"],
  test: async ctx => { … },
},
```

Server whose CapabilityStatement has no `rest.interaction.code = transaction`:

```
– unsupported   CapabilityStatement: no system transaction
```

The test function is not called.

## 5. Data from a fixture

```ts
fixtures: {
  patient: {
    resources: {
      pt: { resourceType: "Patient", name: [{ family: "CrudRead" }], birthDate: "1990-02-03" },
    },
  },
},
tests: {
  read: {
    title: "[http-read] read returns 200 and the same content",
    features: ["interaction:Patient.read"],
    fixtures: ["patient"],
    test: async ctx => {
      const { pt } = ctx.fixtures.patient;          // stored resource: pt.id is a string; pt.meta is optional
      const r = await ctx.server.read("Patient", pt.id);
      ctx.match(r, { status: 200, body: { id: pt.id, birthDate: "1990-02-03" } });
    },
  },
  "read-etag": {
    title: "[http-read] read returns ETag with the version",
    fixtures: ["patient"],                          // same patient, created once
    test: async ctx => {
      const { pt } = ctx.fixtures.patient;
      const versionId = pt.meta?.versionId;
      if (!versionId) throw new Error("Expected a versionId for the ETag check");
      ctx.match(await ctx.server.read("Patient", pt.id), { headers: { etag: `W/"${versionId}"` } });
    },
  },
},
```

HTTP calls in the report of `read`:

```
[fixture patient] POST Patient → 201
                  GET  Patient/7f3a → 200
```

- Resources are plain JSON objects with `resourceType`. No Patient interface or generated FHIR model is required. TypeScript infers the fields you wrote; it does not validate them against a FHIR profile. A successfully stored fixture resource also has `id: string`; `meta` and its `versionId` are optional.
- `fixtures: ["patient"]` selects which keys are available on the test’s `ctx.fixtures`. A typo in the list, a fixture dependency that names no fixture, or access to a fixture the test did not select is a type error.
- A fixture runs once per case on each server, the first time a test asks for it; all its tests get the same value.
- Tests never pass data to each other. Shared data is a fixture.
- One level: fixtures live in the case, next to the tests.

### Import sources

`fixtures.<name>.import` takes NDJSON inputs, one resource per nonblank line. Use suite-relative paths,
local globs, HTTP(S) URLs, or Git sources. Give each resource a `resourceType` and valid FHIR `id`.
The default importer sends transactions of at most 500 PUTs and keeps ids and references. Supply the
referenced resources too; put dependencies first, especially across chunks. File entries are read in
list order and glob matches in sorted order. Import does not populate `ctx.resources` or remap references.
Use dedicated fixture ids: writes (including replacements) are subject to cleanup (§11).

A fixture may import versioned NDJSON, for example:

```ts
fixtures: { linked: { import: ["git+https://github.com/FHIR/sql-on-fhir-v2.git#main:tests/data/*.ndjson"] } }
```

Use `git+https://<repo>#<ref>:<relative-path-or-glob>` (or `git+file:///…` for a local repo).
Branches, tags and reachable commit hashes work. The runner fetches a shallow checkout once per URL/ref
under `.fhirtone/cache/fixtures/` in the working directory. Repeated runs reuse that snapshot, even for
a moving branch; use a different commit ref or remove the cache entry to refresh it. An unfetchable ref
or unmatched path is an import error, not an empty fixture. Prefer a commit hash for reproducibility.

## 5a. Data vs fixtures

```ts
import { defineCase } from "fhirtone";

export default defineCase({
  title: "Patient inputs",
  data: {                                   // plain data: NOT sent to the server
    families: ["Smith", "Doe"],
    badDates: ["03/02/1990", "1990-13-01"],
  },
  fixtures: {                               // loaded INTO the server before the tests that need them
    patient: { resources: { pt: { resourceType: "Patient", name: [{ family: "Smith" }] } } },
  },
  tests: {
    "reject-bad-dates": {
      title: "create with a bad birthDate is rejected",
      data: { status: [400, 422] },         // the test's own data, merged over the case's
      test: async ctx => {
        for (const d of ctx.data.badDates) {
          const r = await ctx.server.create(ctx.gen.patient({ birthDate: d }));
          ctx.match(r, { status: ctx.is.OneOf(...ctx.data.status) });
        }
      },
    },
  },
});
```

`ctx.data` in `reject-bad-dates` has both `badDates: string[]` and `status: number[]`.
The merge is shallow: a test field replaces a case field of the same name. Other tests and fixture setup do not see this test’s `status`.

| | `data` | `fixtures` |
|---|---|---|
| what | inputs, expected values, tables | resources the server must have |
| touches the server | never | yes: truncate / import / create / setup |
| in the test | `ctx.data.x` | `ctx.fixtures.key` (setup result, or created resources) |
| when | always there | once per case per server, on first use |

Files of the suite folder: `await ctx.file("data/cases.json")` (`.ndjson` → array, `.json` → value,
otherwise text).

## 5b. Read-only tests

```ts
read: {
  title: "[http-read] read returns 200 and the same content",
  readOnly: true,                 // the test only reads: no side effects
  fixtures: ["patient"],          // fixtures may still write
  test: async ctx => { … },
},
```

The runner audits each requested method and URL at dispatch, even after the 200-exchange report cap.
GET, HEAD, OPTIONS and POST to a path ending in `/_search` count as reads. A query containing `/_search`
does not. For a known non-mutating POST operation, opt in explicitly, e.g.
`config: { safe: [/\/\$sql-run(\?|$)/] }` on the case. Patterns match the requested URL (relative for
adapters without a base). This is an audit, not a sandbox: an unapproved write still goes out, but turns a pass into

```
✘ fail   readOnly test wrote: POST http://…/Patient
```

What it gives: read-only tests can run in parallel and on shared servers, and run again against the same
data without new fixtures **(planned)**. Tests without the mark are assumed to write.

## 6. Resources that point to each other

```ts
chart: {
  resources: {
    pt:  { resourceType: "Patient", gender: "male" },
    enc: { resourceType: "Encounter", status: "finished", class: { system: "http://terminology.hl7.org/CodeSystem/v3-ActCode", code: "AMB" }, subject: { reference: "@pt" } },
    hr:  { resourceType: "Observation", status: "final", code: { text: "heart rate" },
           subject: { reference: "@pt" }, encounter: { reference: "@enc" } },
  },
},
```

Created in key order. `"@pt"` becomes `"Patient/<id the server gave>"` before `enc` is sent.
`ctx.fixtures.chart` is `{ pt, enc, hr }`.

## 7. A fixture with code

```ts
versioned: {
  resources: { v1: { resourceType: "Patient", gender: "female" } },
  setup: async ctx => {
    const v1 = ctx.resources.v1;                                  // created by `resources`
    const v2 = ctx.ok(await ctx.server.update({ ...v1, gender: "male" }, {
      headers: { Prefer: "return=representation" },
    }));
    return { v1, v2 };                                            // the value of the fixture
  },
},
```

- Order: `truncate` → `import` → `resources` → `setup`. Each is optional.
- Within setup, `ctx.resources` contains this fixture’s created resources. A test declaring `fixtures: ["versioned"]` gets the inferred setup result: `ctx.fixtures.versioned.v1` and `.v2`. If setup is absent or returns nothing, the test gets the created resource map instead.
- A fixture can list other fixtures in `fixtures`. Those keys are checked; a dependency’s value inside another fixture’s setup is `unknown` and must be narrowed before use.
- `ctx.ok(r)` needs a non-null JSON body and 2xx status; otherwise it throws `SetupError` (see §9).

## 8. Starting from an empty type

```ts
fixtures: { "empty-patients": { truncate: ["Patient"] } },
tests: {
  "type-history": {
    title: "[http-history] _history on a type lists exactly what was written",
    fixtures: ["empty-patients"],
    test: async ctx => {
      for (let i = 0; i < 2; i++) {
        ctx.match(await ctx.server.create(ctx.gen.patient()), { status: 201 });
      }
      ctx.match(await ctx.server.history("Patient"), { status: 200, body: { entry: { $length: 2 } } });
    },
  },
},
```

`truncate` deletes every resource of the type. Only for servers fhirtone owns; on a shared server **(planned)**
such a fixture is `unsupported`.

## 9. When preparation breaks

```ts
deleted: {
  resources: { pt: { resourceType: "Patient" } },
  setup: async ctx => {
    const r = await ctx.server.delete("Patient", ctx.resources.pt.id);
    ctx.match(r, { status: (s: number) => s >= 200 && s < 300 });
  },
},
```

DELETE may succeed with 204 and no body, so check the status rather than calling `ctx.ok`. If the DELETE answers 405, the fixture’s match fails: every test that needs `deleted` is reported as `error`.

When a preparation step *requires* a response body, use `ctx.ok(r)`. It returns the non-null parsed body of a 2xx response; any other status or a null body throws `SetupError` and is reported as `error`, including when called inside a test.

`fail` = the server answered a check wrongly. `error` = we could not even prepare the check. They are
counted apart.

## 10. Fresh data inside a test

```ts
update: {
  title: "[http-update] update returns 200 and a different versionId",
  test: async ctx => {
    const representation = { headers: { Prefer: "return=representation" } };
    const pt = ctx.ok(await ctx.server.create(ctx.gen.patient(), representation));
    const previous = pt.meta?.versionId;
    if (!pt.id || !previous) throw new Error("Expected an id and versionId after create");
    const r = await ctx.server.update({ ...pt, gender: "male" }, representation);
    ctx.match(r, { status: 200, body: { meta: { versionId: (v: unknown) => typeof v === "string" && !!v && v !== previous } } });
  },
},
```

A test that changes data makes its own. `ctx.gen.patient(over)` returns a valid Patient; fields given
replace the defaults; names carry a per-run tag:

```ts
ctx.gen.patient()                       // { resourceType: "Patient", name: [{ family: "Fam<run>-1", … }], gender: "female", birthDate: "1990-02-03" }
ctx.gen.patient({ id: "pt-1" })         // same, with id (for PUT)
ctx.gen.observation({ subject: "Patient/7f3a" })
ctx.gen.transaction([pt, obs])          // Bundle of POSTs with urn:uuid fullUrls
ctx.gen.uid("x-")                       // "x-<run>-3"
```

Generators only build resources. They will move into a separate library (per FHIR version, per IG).

## 11. Cleanup

Nothing to write. After a case finishes on a server:

```
[hapi] fhir-r4: cleanup: deleted 15 of 15 created/imported resources
```

The runner records created ids (`201` + `Location`, including transaction entries) and the `Type/id`
of each committed import write. It tries each distinct id once, in reverse write order, even after a
fixture fails partway through. By default this sends FHIR DELETEs; 404 and 410 already mean gone.
Cleanup is not a rollback: it deletes a resource whose id the import overwrote; it does not restore its
previous contents or purge its history. Use isolated servers or fixture-owned ids. `cleanup: false`
retains the case’s data. `FHIRTONE_KEEP=1` retains both data and runner-started servers for inspection.

## 12. Order without data

```ts
"delete-last": {
  title: "delete after the reads",
  after: ["read", "read-etag"],
  test: async ctx => { … },
},
```

`after` takes test ids from the same case, not fixture names; `defineCase` checks them. `read` and `read-etag` run first, whatever their result. Nothing is passed. Rarely needed: tests that
share a fixture usually should not change it.

## 13. Something the test finds out itself

```ts
"search-modifier-missing": {
  title: "search with :missing",
  features: ["search:Patient.birthdate"],
  test: async ctx => {
    const r = await ctx.server.search("Patient", { "birthdate:missing": "true" });
    if (r.status === 400 && /modifier/i.test(r.text)) ctx.unsupported("server rejects :missing");
    ctx.match(r, { status: 200 });
  },
},
```

```
– unsupported   server rejects :missing
```

For what CapabilityStatement cannot say (modifiers, chaining, `_summary`, `Prefer`).

## 14. Waiting for the server

```ts
"export-ready": {
  title: "$export finishes",
  features: ["op:$export"],
  test: async ctx => {
    const kick = await ctx.server.operation("$export", {}, { headers: { Prefer: "respond-async" } });
    const poll = kick.headers.get("content-location")!;
    await ctx.eventually(async () => ctx.match(await ctx.server.request("GET", poll), { status: 200 }),
                         { timeoutMs: 120_000, everyMs: 2_000 });
  },
  timeoutMs: 180_000,
},
```

`ctx.eventually` retries until the function stops throwing, then gives up with the last mismatch.

## 15. `features` — written against CapabilityStatement

```ts
features: [
  "interaction:Patient.create",       // rest.resource[Patient].interaction.code = create
  "interaction:transaction",          // rest.interaction.code = transaction
  "search:Patient.family",            // searchParam family (resolved to SearchParameter/individual-family)
  "search:Patient.http://hl7.org/fhir/us/core/SearchParameter/us-core-race",
  "op:Patient.$validate",             // operation validate on Patient (or system level)
  "op:http://hl7.org/fhir/uv/bulkdata/OperationDefinition/export",
  "profile:Patient.http://hl7.org/fhir/us/core/StructureDefinition/us-core-patient",
  "caps:Patient.conditionalCreate",   // rest.resource[Patient].conditionalCreate = true
  "caps:Patient.versioning=versioned-update",
  "instantiates:http://hl7.org/fhir/us/core/CapabilityStatement/us-core-server",
  "feature:http://example.org/FeatureDefinition/x=true",   // HL7 Application Feature Framework
]
```

Form: `kind:[Type.]ref[=value]`, `ref` is a short code or a canonical URL.

Three answers:

```
interaction:Patient.create   declared                  → test runs
interaction:Patient.patch    not declared              → – unsupported  CapabilityStatement: no patch on Patient
caps:Patient.updateCreate    flag absent (HAPI omits)  → test runs, note "not declared" in the report
caps:Patient.updateCreate    declared false            → – unsupported
```

A typo is a suite error, not unsupported:

```
features: ["interaction:Patient.creat"]   → ! error  unknown interaction "creat" — one of read, vread, …
```

## 16. A suite as a CapabilityStatement

```
$ fhirtone caps fhir-r4
{ "resourceType": "CapabilityStatement", "kind": "requirements",
  "url": "https://fhirtone.dev/suites/fhir-r4",
  "rest": [{ "mode": "server",
             "interaction": [{ "code": "transaction" }],
             "resource": [{ "type": "Patient",
                            "interaction": [{ "code": "create" }, { "code": "read" }, …] }] }] }

$ fhirtone caps fhir-r4 --against hapi
interaction:Patient.create     yes
interaction:Patient.patch      no
caps:Patient.updateCreate      not declared

$ fhirtone caps fhir-r4 --coverage statement.json
SHALL interaction:Patient.vread   covered by fhir-r4#crud/vread
```

Built from the per-test `features`, so it always matches what the suite really checks. Features of the test's fixtures count too.
`--coverage` takes a file or URL; the level comes from the `capabilitystatement-expectation` extension.
Code: `src/requirements.ts`, `src/caps.ts` (tests: `src/caps.test.ts`).

## 17. A test reads as its HTTP exchange

```ts
"run-reference": {
  title: "[run-1] subjectReference over GET runs a stored ViewDefinition",
  test: async ctx => {
    const r = await ctx.fns.get({
      path: "$sql-run",
      query: { subjectReference: "ViewDefinition/ftsof-patients", _format: "json" },
    });
    ctx.match(r, {
      status: 200,
      body: ctx.is.unordered([
        { id: "ftsof-p1", gender: "male", birth_date: "1980-01-01" },
        { id: "ftsof-p2", gender: "female", birth_date: "1990-05-05" },
      ]),
    });
  },
},
```

The request is written as it goes over the wire and the whole expected answer is one pattern. Data is inlined, even
when tests repeat it: a reader never has to jump to a constant or a `data` block. Request helpers keep REST semantics
(`get(path, query)`, `post(path, body)`, body objects instead of strings) and parse the body by its Content-Type; they
never assert. Shared helpers are the suite object (`suite.ts`, `defineFns`): `ctx.fns.<name>` in tests, each server
call a step in the report. When many tests differ only in data, a generator writes the file with every test in full
(`suites/sql-on-fhir/engine/generate.ts`, 144 engine tests; their inputs in `data`, read as `ctx.test.data`).
`ctx.test` is the running test's declaration (id, title, spec, features, tags, fixtures, readOnly, after, timeoutMs, data),
read-only. `fhirtone run sql-on-fhir#engine/basic` runs every `engine/basic.*` test: an id also selects its dotted children.

## 18. One test at a time

```
$ fhirtone run fhir-r4#crud/read --server hapi
[fixture patient] POST Patient → 201
crud/read  ✔ pass  (8 ms)
cleanup: deleted 1 of 1

$ fhirtone plan fhir-r4#crud/vread
crud/vread  [3.1.0.3] vread returns the first version  (read-only)
            features: interaction:Patient.vread
            fixture versioned (resources, setup)
```

## 19. What `ctx` has

```ts
test: async ctx => {
  ctx.server        // the server under test; every call recorded
  ctx.match(a, p)   // §3
  ctx.is.String     // predicates for match (§3)
  ctx.expect(a)     // bun's expect (no snapshots)
  ctx.fixtures.x    // §5
  ctx.ok(r)         // 2xx with non-null body → body; otherwise SetupError (§9)
  ctx.unsupported() // §13
  ctx.eventually()  // §14
  ctx.gen           // §10
  ctx.data.x        // plain data of the case and the test (§5a)
  ctx.file("data/patients.ndjson")   // a file of the suite folder
  ctx.log("note", value)             // a line in the report
  ctx.signal        // aborted on timeout
}
```

## 20. Statuses

```
✔ pass         the check held
✘ fail         the server answered, the check did not hold
– unsupported  the server does not declare what the test needs (or the test said so)
! error        could not prepare: fixture failed, ctx.ok on a non-2xx or null body, fixture timeout, bad suite
○ skip         explicit bun:test skip without an unmet requirement; native selectors omit results
```

A native test defaults to 30 seconds; set `timeoutMs` on that test for a different deadline. Expiry
fails the test, aborts in-flight `ctx.server.fetch` requests and prevents later requests from reaching
the adapter (including higher-level HTTP helpers). A caller-provided signal is combined with the test
signal. Arbitrary JS is not forcibly stopped: pass `ctx.signal` into waits and other async work.
Fixture setup has its own 60-second deadline; setup failures are reported as errors.

## Still open

- Parallel runs: servers in parallel first; tests in parallel only without `truncate` fixtures.

- Move the remaining bun:test suites to the native format. All shipped servers already use `FHIRServer` classes.
