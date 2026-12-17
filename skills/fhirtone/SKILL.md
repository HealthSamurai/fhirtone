---
name: fhirtone
description: Write and run FHIR conformance tests with the fhirtone CLI — suites of tests tied to spec rules, run against FHIR servers (HAPI, Aidbox, Candle, Medplum, MS FHIR or your own) with every HTTP exchange kept as evidence. Use when testing a FHIR server or an Implementation Guide, writing or fixing fhirtone suites, cases, fixtures or server adapters, or explaining why a server breaks a FHIR rule.
---

# fhirtone

fhirtone runs **suites** (the tests of one spec or IG) against **servers** and records each HTTP exchange.
Every command takes selectors: `fhir-r4` (suite) → `fhir-r4#crud` (case) → `fhir-r4#crud/read` (test).

## Setup

Check `fhirtone --version`. If the command is missing, install the binary (no Bun or Node needed; assets for
darwin-x64, linux-x64, linux-arm64 and windows-x64.exe are on https://github.com/HealthSamurai/fhirtone/releases):

```sh
curl -L https://github.com/HealthSamurai/fhirtone/releases/download/v0.0.1-alpha.0/fhirtone-darwin-arm64.tar.gz | tar xz
sudo mv fhirtone /usr/local/bin/
```

With a checkout instead: `alias fhirtone="bun ~/fhirtone/src/cli.ts"`. Then create a test project. Its config
takes suites and servers from the project itself (`.`) and from the fhirtone repo (`--from` adds sources):

```sh
fhirtone init my-tests && cd my-tests
fhirtone ls                       # suites and servers it can use
```

Inside the fhirtone repo itself, skip `init`: its `fhirtone.config.ts` already uses `.`.

## Run and read results

```sh
fhirtone suites [text | suite | suite#case]            # find tests; each line starts with a selector
fhirtone plan fhir-r4#crud                             # tests, rule links, features, fixtures — no server
fhirtone run fhir-r4#crud --server hapi,candle         # managed servers start in Docker and are removed after
fhirtone results --status fail,error                   # latest run, one line per test (its run id is printed)
fhirtone show fhir-r4#crud/read --server hapi --body   # message, rule, versions, every request and response
fhirtone show fhir-r4#crud/read --server hapi --previous   # compare with the earlier run of the same test
fhirtone repl --server hapi 'metadata Patient' 'search Patient _count=5'   # ask a server now, read-only
fhirtone ui                                            # matrix → server → test with HTTP evidence
```

- **Tests write data.** `<ID>_URL` (e.g. `HAPI_URL=http://localhost:8080/fhir`) attaches to a running server
  instead of starting one; use it only for a server whose data can be lost.
- `--json` works on `suites`, `results`, `show` and `repl`. `run` exits 1 when a test fails or errors; `results`
  and `show` exit 2 for an unknown run, server or test.
- `caps fhir-r4#crud --against hapi` predicts from `/metadata` only: `yes` means the test will run, not pass.
- `show` lists the test's own requests and its fixture setup. Cleanup DELETEs run after the case and are not
  there; check them with `repl` (`search Patient _count=5` before and after).

## Write tests

```
suites/my-ig/                 folder name = suite id
  package.json                npm name and version + "fhirtone": { title, spec: { canonical, version }, cases }
  cases/read.ts               one case: export default defineCase({ title, fixtures, tests })
```

```sh
fhirtone new suite my-ig --spec http://hl7.org/fhir/R4 --spec-version 4.0.1   # package.json, cases/, README
fhirtone new case my-ig read                                                  # cases/read.ts, listed in package.json
```

```ts
// suite.ts — the suite's helpers on ctx.fns: the REST helpers of the SDK plus your own
import { defineFns, rest } from "fhirtone";
export const suite = defineFns({ ...rest });

// cases/crud.ts
import { suite } from "../suite";

export default suite.defineCase({
  title: "RESTful API: read",
  spec: "http.html",                                            // resolved against fhirtone.spec.canonical
  quote: "This page describes the RESTful interactions of FHIR.",
  fixtures: { patient: { resources: { pt: { resourceType: "Patient", birthDate: "1990-02-03" } } } },
  tests: {
    // ---- 3.1.0.2 read
    read: {                                                     // stable id: results are compared by it
      title: "[3.1.0.2] read returns 200 and the same content", // [section] or [req-id] of the rule
      spec: "http.html#read",
      quote: "The read interaction accesses the current contents of a resource.",
      features: ["interaction:Patient.read"],                   // not declared by the server → unsupported
      readOnly: true,                                           // the runner checks the test only reads
      fixtures: ["patient"],
      async test(ctx) {
        const { pt } = ctx.fixtures.patient;
        const r = await ctx.fns.get({ path: `Patient/${pt.id}` });
        ctx.match(r, { status: 200, body: { resourceType: "Patient", id: pt.id, birthDate: "1990-02-03" } });
      },
    },
  },
});
```

1. **Find the rule.** Identify the spec version and section. Tell required behaviour from allowed alternatives
   before choosing an assertion.
2. **One test, one rule.** Stable id, a `spec` link and a `[3.1.0.2]` or `[req-id]` anchor in the title (only a
   dotted section number or a hyphenated id counts). Declare `features` against `/metadata`: a missing required
   interaction is `unsupported`; an omitted optional flag lets the test run; `"a or b"` is met by either. Write
   every test out in full: no `cases()`, no tables of rows, no loops that make tests. When many tests differ only in data,
   generate the case file (every test still written out in it). Bump `version` in `package.json` when tests change.
   See **Readable tests** below.
3. **Isolate data.** Disposable servers, setup inside the test that needs it (fixtures only for large shared data), fresh `ctx.gen` data for tests that write
   (`ctx.gen.patient({ birthDate: "1950-01-01" })` — overrides replace whole fields; nothing is validated).
   Mark `readOnly: true` only when the test's own requests are safe. Fixture imports can overwrite ids; cleanup
   deletes, it does not restore.
4. **Assert the spec, not the implementation.** `ctx.match` checks only the listed fields; check the HTTP status
   explicitly. Interaction methods return 4xx/5xx, they do not throw. `ctx.ok(r)` is for preparation that needs
   a non-null body; `ctx.unsupported(reason)` for a prerequisite found at run time, not for a failed assertion.
5. **Compare at least two servers.** `plan`, then `run` on two disposable servers, then `show` the differences.
   Recheck the spec and fixture assumptions. Fix test bugs; report a real deviation without weakening the
   assertion to make a server pass.

Statuses: pass; fail = an assertion failed (the server breaks the rule); unsupported = not declared or
`ctx.unsupported`; error = setup, `ctx.ok` or a timeout broke, the rule was not checked.

### Readable tests

A test reads top to bottom as the HTTP exchange it checks: the request as it goes over the wire, then the whole
expected answer. Repeating data between tests is fine; indirection is not.

- **Inline the request and the expected values.** Put the resources, the view, the query and the expected rows
  right in the call and in `ctx.match`, even when a neighbouring test has the same ones. Do not move them into
  `data` or a constant just to share them. `data` + `ctx.test.data` is only for a generated case file.
- **Inline setup.** A test creates what it needs in its own body: the `ctx.fns.post` / `put` / `delete` calls
  with the resources written out at the top of the test, ids from `ctx.gen.uid()` or fixed ones, then the request
  under test and one `ctx.match`. Fixtures only for large shared data (an import of many resources). A test that
  writes its own setup is not `readOnly`.
- **Requests as over the wire.** Method, path, query, headers and body stay visible in the test. The SDK's
  `rest` helpers do that, each taking one request object `{ path, query?, headers?, body? }` — named fields, never
  positional arguments: `ctx.fns.get({ path, query })`, `post({ path, headers, body })`, `put`, `patch`, `delete` —
  `ctx.fns.put({ path: `Patient/${id}`, headers: { "If-Match": etag }, body: { resourceType: "Patient", id, gender: "male" } })`,
  `ctx.fns.post({ path: "", body: { resourceType: "Bundle", type: "transaction", entry: [...] } })`. Not `ctx.server.read/create/…`
  in tests, and no operation wrappers (`runPost(params)`, `createPatient()`) that hide the method, path or body.
  Accept and Content-Type default to `application/fhir+json`. `ctx.server.*` stays for fixture setup.
- **The helper parses, the test asserts.** Each returns `{ status, headers, text, body }` with `body` parsed by
  its Content-Type (json → value, ndjson → rows, csv → row objects by the header, empty → null), so the test needs
  no `json(…)`, `ids(…)` chains. Helpers never assert and do not throw on 4xx/5xx.
- **One request, one check: `match*`.** When the test needs nothing else from the answer, `matchGet(request,
  expect)`, `matchPost`, `matchPut`, `matchPatch`, `matchDelete` send and `ctx.match` in one step: the request
  object first, the expected answer `{ status, headers, body }` second — `await ctx.fns.matchGet({ path:
  `Patient/${pt.id}` }, { status: 200, body: { id: pt.id } })`. Keep `get`/`post` + `ctx.match` when the answer is used later.
- **One `ctx.match` for the answer.** Status, headers and body in one pattern. Rows whose order the spec leaves
  open: `body: ctx.is.unordered([{ id: "p1", … }, { id: "p2", … }])` (exactly these, any order).
- **Shared helpers live in the suite object.** `suite.ts` exports `defineFns({ ...rest, kickOff, … }, { sqlQuery, … })`:
  the first group gets the test's ctx and each call is a step in the report with its HTTP calls under it, the
  second group are plain builders and parsers. Cases use `suite.defineCase({...})` and call `ctx.fns.<name>`; the
  web page lists the helpers on the case page and opens their code.
- **Follow the spec page.** One case per spec page, a `// ---- 3.1.0.2 read` section per chapter in the page's order, one test
  per rule of a subsection or per row of an error table, the rule's anchor in the title (`[run-1]`).
- **Link and quote the spec.** Every test and every case has `spec` (the page and anchor of the rule:
  `"OperationDefinition-SQLRun.html#run-2"`) and `quote` (the spec's own words for that rule, copied as written,
  a sentence or two — not a paraphrase). A case's quote says what the page covers. The web page shows the quote
  under the link, `fhirtone plan` prints it as `says:`.

Bad — the reader has to decode helpers and jump to `data`:

```ts
const { view, resource, expect } = ctx.test.data;
const r = await runPost(ctx, [{ name: "subjectResource", resource: view }, ...resource.map(resource => ({ name: "resource", resource }))]);
ctx.expect(r.status).toBe(200);
ctx.expect(ids(json(r.text))).toEqual(expect);
```

Good — the request and the answer as they are:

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

## Add a server

A server is `servers/<id>/server.ts`, a class whose folder name is the `--server` id. It **attaches** to a running
server through `<ID>_URL`, or is **managed**: `start` brings it up in Docker on the given port and `stop` removes it.

```sh
fhirtone new server my-fhir --title "My FHIR"     # attaches through MY_FHIR_URL
MY_FHIR_URL=http://localhost:8080/fhir fhirtone caps --against my-fhir
MY_FHIR_URL=http://localhost:8080/fhir fhirtone run fhir-r4#crud --server my-fhir
```

```ts
import { FHIRServer, resolve } from "fhirtone";

export default class MyFhir extends FHIRServer {
  title = "My FHIR";
  base = process.env.MY_FHIR_URL ?? "";
  fetch(input: RequestInfo | URL, init?: RequestInit) {
    return fetch(resolve(this.base, input), init);   // add auth headers here
  }
}
```

For a managed server extend `ComposeServer`, put `docker-compose.yaml` next to `server.ts` and call
`this.up(opts, base, ports)` in `start`. Optional `import(files)` and `truncate(types)` speed up fixtures;
optional `viewRun()` runs the sql-on-fhir engine tests on a server without `$sql-run`. Keep server-specific setup
out of suites.

## Reference

`fhirtone docs <topic>` prints the reference of the installed version:

- **Level of the rule.** `level: "SHALL" | "SHOULD" | "MAY"` — the conformance word the quote uses. A SHALL test fails
  a non-conformant server; a SHOULD test fails too but reports show it as a recommendation; test a MAY only to check
  that an advertised option works (otherwise `unsupported`).
- `suite-package` — `package.json`, the `fhirtone` key, case files, suites as npm packages
- `testsuite` — test fields, feature gates, fixtures and cleanup, `ctx`, generators, test data and `ctx.test`
- `match` — `ctx.match` patterns and `ctx.is` predicates
- `server` — the `FHIRServer` contract, attach vs managed, auth, import, truncate, an offline mock check

## Working on fhirtone itself

In the fhirtone repo, finish every change with `bun test src && bun run typecheck`. Without Docker or network,
check a change on the synthetic server in `examples/managed-mock` (`fhirtone docs server`, "offline check"):

```sh
echo 'export default { sources: [".", "examples/managed-mock"] };' > /tmp/mock.config.ts
MOCK_MODE=ok fhirtone run 'fhir-r4#crud/read' --server mock --config /tmp/mock.config.ts   # fail500 → fail, noread → unsupported
```
