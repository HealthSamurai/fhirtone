---
name: fhirtone
description: Write and run FHIR conformance test suites with fhirtone (suites × servers → matrix). Use when asked to write tests for a FHIR server, spec or IG (CRUD, search, operations, SQL on FHIR, bulk), add fixtures or test data, wrap a FHIR server for testing, run suites against Aidbox/HAPI/Medplum/Candle/MS FHIR/sof-js, or read fhirtone results.
---

# fhirtone

A suite is a plain TypeScript object in `suites/<id>/suite.ts`. A server is a class in `servers/<id>/server.ts`.
`fhirtone run` runs every suite on every server and writes a matrix of results.

The repo root is this skill: `SKILL.md` here, the full spec in `docs/design.md` (suites, by example)
and `docs/server.md` (servers). Read the section you need before writing something unusual.

## Commands

```sh
bun src/cli.ts ls                                         # suites and servers
bun src/cli.ts plan fhir-crud#read                         # tests, features, fixtures — no server
bun src/cli.ts run hello fhir-crud --server aidbox,hapi    # run; one test: fhir-crud#read,vread
bun src/cli.ts caps fhir-crud --against hapi               # each feature vs the server's CapabilityStatement
bun test src                                               # unit tests of fhirtone itself
```

A running server is taken from env (`AIDBOX_URL`, `HAPI_URL`, `CANDLE_URL`, `MEDPLUM_URL`, `MSFHIR_URL`,
`SOFJS_URL`); otherwise fhirtone starts it (docker compose in `servers/<id>/`). Results:
`.fhirtone/reports/<run>/results.ndjson`; UI: `bun src/ui/server.ts --config fhirtone.config.ts`.

## The smallest suite

```ts
import type { TestSuite } from "fhirtone";

export default {
  title: "Hello",
  tests: {
    metadata: {
      title: "server returns a CapabilityStatement",
      readOnly: true,
      test: async ctx => {
        ctx.match(await ctx.server.fetch("metadata"), {
          status: 200,
          headers: { "content-type": /fhir\+json/ },
          body: { resourceType: "CapabilityStatement" },
        });
      },
    },
  },
} satisfies TestSuite;
```

- `tests` is one flat level; the key is the test id (report, UI, `suite#id` on the CLI).
- Everything comes from `ctx`. No globals, no registration.

## Writing a test

```ts
read: {
  title: "[3.1.0.2] read returns 200 and the same content",   // [anchor] = section of the spec
  features: ["interaction:Patient.read"],                      // not declared by the server → unsupported
  fixtures: ["patient"],                                       // prepared once per server
  readOnly: true,                                              // the runner fails it if it writes
  test: async ctx => {
    const { pt } = ctx.fixtures.patient;
    ctx.match(await ctx.server.read("Patient", pt.id), {
      status: 200,
      body: { id: pt.id, meta: { versionId: ctx.is.Present } },
    });
  },
},
```

Rules that make a good test:

1. **Title starts with the spec anchor** in brackets: `[3.1.0.8]`, `[run-1]`. It links the result to the spec.
2. **One behaviour per test.** Check status, headers and body in one `ctx.match`; it lists every mismatch.
3. **Declare what the server must support** in `features` (form `kind:[Type.]ref[=value]`:
   `interaction:Patient.create`, `interaction:transaction`, `search:Patient.family`, `op:$validate`,
   `caps:Patient.conditionalCreate`). Missing → `unsupported`, the test is not called. A typo is an error.
4. **Find out at run time** what CapabilityStatement cannot say: `ctx.unsupported("server rejects :missing")`.
5. **Shared data is a fixture; a test that changes data makes its own** with `ctx.gen.patient({...})`.
   Tests never pass data to each other.
6. **Mark tests that only read** `readOnly: true`. Writes are detected at the request, whatever is in the report.
7. **`ctx.ok(r)`** when a call is preparation, not the check: non-2xx → `error`, not `fail`.

## `ctx`

| | |
|---|---|
| `ctx.server.fetch(url, init)` | JS `fetch` to the FHIR base, auth added, JSON body parsed into `r.body` |
| `ctx.server.read/vread/create/update/patch/delete/search/history/transaction/batch/operation` | one request each; never throw; `{ status, headers, body, text }` |
| `ctx.server.resources.create/read/search…` | throw on non-2xx, return the resource; `search` follows `next` links |
| `ctx.match(actual, pattern)` | partial match, see below |
| `ctx.is.*` | predicates for match |
| `ctx.expect` | bun's expect |
| `ctx.ok(r)` | 2xx → body, else `error` |
| `ctx.unsupported(why)` | end as `unsupported` |
| `ctx.eventually(fn, { timeoutMs, everyMs })` | retry until it stops throwing (async jobs, indexing) |
| `ctx.gen.patient/observation/transaction/uid` | fresh valid test data, unique per run |
| `ctx.fixtures.<key>` · `ctx.data` · `ctx.file("data/x.ndjson")` | prepared data · plain data · suite files |
| `ctx.log(msg, value)` · `ctx.signal` | note in the report · aborted on timeout — pass it on |

## `ctx.match` patterns

Keys not in the pattern are ignored. A value is equal; a RegExp tests a string; a function is a predicate.
An array pattern matches the first items in order.

```ts
ctx.match(r, {
  status: { $enum: [200, 201] },
  headers: { location: /Patient\/[^/]+/ },           // header names case-insensitive
  body: {
    id: ctx.is.Id,
    meta: { lastUpdated: ctx.is.Instant },
    subject: { reference: ctx.is.Reference.of("Patient") },
    identifier: ctx.is.contains({ system: "urn:mrn" }),
    telecom: ctx.is.every({ value: ctx.is.NotBlank }),
    entry: ctx.is.length(2),
    gender: ctx.is.not("unknown"),
    deceasedBoolean: ctx.is.Undefined,
  },
});
```

`ctx.is`: `String Number Boolean Array Object`, `Present Nil Null Undefined NotBlank NotEmpty`,
`Id Code Uri Url Uuid Date DateTime Instant DateString Integer PositiveInt UnsignedInt`,
`Reference`, `Reference.of(type)`, `Resource(type)`, `OneOf(...values)`,
`every(p) contains(p) oneOf(...p) not(p) length(n | fn)`.

## Fixtures

```ts
fixtures: {
  org:     { resources: { o: { resourceType: "Organization", name: "Acme" } } },
  patient: {
    fixtures: ["org"],                        // builds on another fixture
    truncate: ["Patient"],                    // delete all of the type first (owned servers only)
    import: ["data/*.ndjson"],                // NDJSON, ids kept; also https://… and git+https://repo.git#<ref>:path/*.ndjson
    resources: {                              // created in key order
      pt:  { resourceType: "Patient", managingOrganization: { reference: "@o" } },   // "@key" → Type/<id>
      obs: { resourceType: "Observation", status: "final", code: { text: "x" }, subject: { reference: "@pt" } },
    },
    setup: async ctx => { /* any code; sees ctx.resources; return value becomes the fixture */ },
  },
},
```

- Steps run in order: `truncate → import → resources → setup`, once per server, on first use.
- A failed fixture makes its tests `error`, not `fail`.
- Everything created or imported is deleted after the suite. Turn it off with `cleanup: false`.
- For git imports, pin a commit hash: the checkout is cached per URL and ref.

## Many cases from a table

```ts
import { cases, type TestSuite } from "fhirtone";
const rows = [{ id: "eq", q: "birthdate=1990-02-03", n: 1 }, { id: "lt", q: "birthdate=lt1990-01-01", n: 0 }];

tests: {
  ...cases("date", rows, {
    title: r => `[3.1.1.5] Patient?${r.q} → ${r.n}`,
    fixtures: ["one"], readOnly: true,
    test: r => async ctx => ctx.match(ctx.ok(await ctx.server.search("Patient", `${r.q}&_id=${ctx.fixtures.one.pt.id}`)), { total: r.n }),
  }),
}
```

Ids come from the row (`date.eq`), so they stay stable when rows are added.

## Other suite fields

- `data` — plain data for tests (`ctx.data`), never sent to the server.
- `after: ["read"]` on a test — run after those tests; nothing is passed.
- `timeoutMs` on a test — then its requests are aborted and new ones refused.
- `config: { json: false }` — plain `Response`; `config: { safe: [/\/\$sql-run(\?|$)/] }` — POSTs that do not write.
- `spec: { canonical, version }` — the spec the suite checks.

## Statuses

`pass` · `fail` (the server answered wrongly) · `unsupported` (not declared, or the test said so) ·
`error` (could not prepare: fixture, `ctx.ok`, timeout, bad suite) · `skip` (filtered out).

## Wrapping a server

```ts
// servers/<id>/server.ts
import { FHIRServer, type StartOpts } from "fhirtone";

export default class MyServer extends FHIRServer {
  title = "My FHIR server";
  base = process.env.MY_URL ?? "";
  async start(o: StartOpts) { /* docker compose up -p o.runId in o.dir, wait for /metadata */ }
  async stop() { /* docker compose down -v */ }
  async fetch(input: RequestInfo | URL, init?: RequestInit) {
    return fetch(input, { ...init, headers: { ...init?.headers, authorization: "Bearer …" } });
  }
  // optional: truncate(type), import(files) — when the server has a faster way than the REST API
}
```

Full interface, lifecycle and admin hooks: `docs/server.md`. Examples: `servers/aidbox`, `servers/sof-js`.

## Before you finish

1. `bun src/cli.ts plan <suite>` — the tests, features and fixtures look right.
2. Run on at least two servers. A test that fails everywhere is usually a wrong test, not a bad server —
   check it against the spec text.
3. `bun test src` and `tsc -p .` stay green.
