---
name: fhirtone
description: Write and run FHIR conformance test suites with fhirtone (suites × servers → matrix). Use when asked to write tests for a FHIR server, spec or IG (CRUD, search, operations, SQL on FHIR, bulk), add fixtures or test data, wrap a FHIR server for testing, run suites against Aidbox/HAPI/Medplum/Candle/MS FHIR/sof-js, or read fhirtone results.
---

# fhirtone

A native suite exports `defineSuite({ ... })` from `suites/<id>/suite.ts`. A server is a class in `servers/<id>/server.ts`.
`fhirtone run` runs every suite on every server and writes a matrix of results.

The repo root is this skill: `SKILL.md` here, the full spec in `docs/design.md` (suites, by example)
and `docs/server.md` (servers). Read the section you need before writing something unusual.

## Commands

```sh
bun src/cli.ts ls                                         # suites and servers
bun src/cli.ts plan fhir-crud#read                         # tests, features, fixtures — no server
bun src/cli.ts plan fhir-transaction                       # R4 transaction and batch conformance
bun src/cli.ts run hello fhir-crud --server aidbox,hapi    # run; one test: fhir-crud#read,vread
bun src/cli.ts caps fhir-crud --against hapi               # each feature vs the server's CapabilityStatement
bun run typecheck                                          # strict check, including suites and servers
bun test src                                               # unit tests of fhirtone itself
```

A running server is taken from env (`AIDBOX_URL`, `HAPI_URL`, `CANDLE_URL`, `MEDPLUM_URL`, `MSFHIR_URL`,
`SOFJS_URL`); otherwise fhirtone starts it (docker compose in `servers/<id>/`). Results:
`.fhirtone/reports/<run>/results.ndjson`; UI: `bun src/ui/server.ts --config fhirtone.config.ts`.

## The smallest suite

```ts
import { defineSuite } from "fhirtone";

export default defineSuite({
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
});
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
7. Use **`ctx.ok(r)`** when preparation needs a JSON body. On a non-2xx or a null body it throws `SetupError` (`error`, not `fail`). For a DELETE that can succeed without a body, use `ctx.match(await ctx.server.delete("Patient", pt.id), { status: (s: number) => s >= 200 && s < 300 })`.

## `ctx`

| | |
|---|---|
| `ctx.server.fetch(url, init)` | JS `fetch` to the FHIR base, auth added, JSON body parsed into `r.body` |
| `ctx.server.read/vread/create/update/patch/delete/search/history/transaction/batch/operation` | one request each; 4xx/5xx are returned, not thrown. `FHIRResponse<T>.body` is `T \| null` (empty or non-JSON → null) |
| `ctx.server.resources.create/read/search…` | throw on non-2xx, return the resource; `search` follows `next` links |
| `ctx.match(actual, pattern)` | partial match, see below |
| `ctx.is.*` | predicates for match |
| `ctx.expect` | bun's expect |
| `ctx.ok(r)` | non-null body of a 2xx, else `SetupError` |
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
  patient: {
    truncate: ["Patient"],                    // delete all of the type first (owned servers only)
    import: ["data/*.ndjson"],                // NDJSON, ids kept; also https://… and git+https://repo.git#<ref>:path/*.ndjson
    resources: {                              // @key refers to an earlier resource of THIS fixture
      o:   { resourceType: "Organization", name: "Acme" },
      pt:  { resourceType: "Patient", managingOrganization: { reference: "@o" } },   // "@key" → Type/<id>
      obs: { resourceType: "Observation", status: "final", code: { text: "x" }, subject: { reference: "@pt" } },
    },
    setup: async ctx => ({ pt: ctx.resources.pt, observationId: ctx.resources.obs.id }),
  },
},
```

- Write resources as plain JSON with `resourceType`; no generated FHIR types are required. Field names and shapes come from your object, not a FHIR schema validator.
- `ctx.resources.pt` has the declared fields and a stored `id: string`; `meta` and `meta.versionId` remain optional. With `fixtures: ["patient"]`, a test sees the setup result (`ctx.fixtures.patient.pt` and `.observationId`). Without a return value it sees the created resources by key instead.
- `defineSuite` checks fixture names on both tests and fixture dependencies. A test sees only the fixtures it requests.
- Steps run in order: `truncate → import → resources → setup`, once per server, on first use.
- A failed fixture makes its tests `error`, not `fail`.
- Everything created or imported is deleted after the suite. Turn it off with `cleanup: false`.
- For git imports, pin a commit hash: the checkout is cached per URL and ref.

## Many cases from a table

```ts
import { cases, defineSuite } from "fhirtone";

export default defineSuite({
  title: "Read unknown resources",
  tests: {
    ...cases("unknown", [{ id: "patient", type: "Patient" }, { id: "observation", type: "Observation" }], {
      title: r => `[http-read] unknown ${r.type} id returns 404`,
      features: r => [`interaction:${r.type}.read`],
      readOnly: true,
      test: r => async ctx => ctx.match(await ctx.server.read(r.type, ctx.gen.uid("absent-")), { status: 404 }),
    }),
  },
});
```

Ids come from the row (`unknown.patient`), so they stay stable when rows are added.

## Other suite fields

- `data` — plain data, never sent to the server. `ctx.data` in a test infers suite fields plus that test’s own `data`; the test value wins for a shared key. Fixture setup sees only suite data.
- `after: ["read"]` on a test — names must be test ids in this suite; run those tests first, without passing their results.
- `timeoutMs` on a test — then its requests are aborted and new ones refused.
- `config: { json: false }` — plain `Response`; `config: { safe: [/\/\$sql-run(\?|$)/] }` — POSTs that do not write.
- `spec: { canonical, version }` — the spec the suite checks.

## Statuses

`pass` · `fail` (the server answered wrongly) · `unsupported` (not declared, or the test said so) ·
`error` (could not prepare: fixture, `ctx.ok`, timeout, bad suite) · `skip` (filtered out).

## Wrapping a server

```ts
// servers/<id>/server.ts
import { FHIRServer, resolve, type StartOpts } from "fhirtone";

export default class MyServer extends FHIRServer {
  title = "My FHIR server";
  base = process.env.MY_URL ?? "";
  async start(o: StartOpts) { /* docker compose up -p o.runId in o.dir, wait for /metadata */ }
  async stop() { /* docker compose down -v */ }
  fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    return fetch(resolve(this.base, input), init);
  }
  // optional: truncate(type), import(files) — when the server has a faster way than the REST API
}
```

Full interface, lifecycle and admin hooks: `docs/server.md`. Examples: `servers/aidbox`, `servers/sof-js`.

## Before you finish

1. `bun src/cli.ts plan <suite>` — the tests, features and fixtures look right.
2. Run on at least two servers. A test that fails everywhere is usually a wrong test, not a bad server —
   check it against the spec text.
3. `bun test src` and `bun run typecheck` stay green.

## Browse or export reports

Run `bun src/cli.ts ui --host 127.0.0.1 --port 4790` and open `/results`. Pick a suite or outcome; select a spec section for tests and HTTP evidence. Server headings open `/server/<id>` (current totals, unsupported reasons, failures and scoped history). Link to the current URL to reproduce a view. No results yet? Run `bun src/cli.ts run hello --server sof-js` first.

Use `bun src/cli.ts report latest --out report.html` for a shareable latest-per-suite/server snapshot, or replace `latest` with a run id for a fixed run. Open the file directly in a browser. Failure bodies are bounded and credentials masked; check for sensitive FHIR data before sharing. `--config` selects the same store for CLI and UI.
