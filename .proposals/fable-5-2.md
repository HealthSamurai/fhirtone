# fhirtone — design options (independent proposal)

Author: delegated agent `claude-fable-5-2`, 2026-12-01.
Inputs read: `REQUIREMENTS.md`, `ARCHITECTURE.md` (v1), the two canvas pages
(k6-style runner v2, sources & conventions v3), `~/fhir262`,
`~/sql-on-fhir` (IG), `~/sql-on-fhir.js`.
Nothing in the repo was changed or committed; this file is untracked.

## Summary

Keep the k6 shape you already chose (own runner, import phase only registers,
tests get a context, folders by convention). Change two things:

1. **Tests talk to the wire, not to an adapter-implemented interface.** The
   server folder supplies only what the spec does not standardise (URL, auth,
   data loading, reset, start/stop). Typed helpers like `sof.run(...)` are
   module code on top of HTTP, the same for every server.
2. **Make the plan and the result format the public contract, not the runner.**
   Thirteen SQL on FHIR implementations already publish result files from their
   own runners; fhirtone should read those from day one.

This is Option 2 plus Option 4 below. The main reason: in a conformance matrix
a server-supplied adapter sits between the test and the thing being graded, and
the existing `$sql-run` / `$sql-export` tests are already plain HTTP tests.

## 1. What I checked

All on this machine, Bun 1.4.5. Scratch work was done in `/tmp` and removed.

| Fact | Where it comes from |
|---|---|
| `describe`/`test` from `bun:test` throw outside the test runner ("Cannot use describe outside of the test runner"). `expect` from `bun:test` works in a plain `bun file.ts`, including `toEqual` diffs, `toMatchObject`, `toThrow`, `resolves`. | ran a 6-line script |
| A loopback HTTP round trip costs about 54 µs (2000 sequential POSTs with a 2 KB JSON body to `Bun.serve` took 109 ms; one run, trivial handler). | ran it |
| `bun add github:FHIR/sql-on-fhir.js` takes about 1 s and writes the sha (`#7fba790`) and a sha512 integrity into `bun.lock`. The installed package has `tests/` with the 22 JSON files. | ran it in a scratch folder |
| The same install brings **no dependencies**: the root `package.json` has none, the real ones (`express`, `fhirpath`, `ajv`…) are in `sof-js/package.json` and were not installed. | `node_modules` had one entry |
| Two Bun `Worker`s can each import the same test file and build the same registration list. | ran it |
| Requirements: 97 statements. SHALL only 32, SHOULD only 25, MAY only 22, mixed 14, empty `conformance` 4. Those four (`com-9`, `com-11`, `sqlview-1`, `sqlview-2`) are all SHALL NOT, marked only by a `requirements-statementshallnot` extension. A statement has only `key`, `requirement`, `conformance`, `extension`. | `Requirements-fromNarrative.json` |
| Statement keys are HTML ids in the spec text: `<span class="fhir-conformance" id="exp-1">`. | `input/pagecontent/OperationDefinition-SQLExport-notes.md` |
| Some statements are not about servers: `sqlquery-notes-1` is "Authors SHOULD keep this graph acyclic". | same JSON |
| JSON cases: 144 tests in 22 files, tags `shareable` 133 and `experimental` 11, no duplicate titles inside a file. Each file lists FHIR versions: 11 files list three, 10 list two, 1 lists none. | `sql-on-fhir.js/tests/*.json` |
| Server tests: 11 files, about 270 tests (271 `test(`/`it(` call sites by grep). They call `fetch(base + path)` directly and poll status URLs with `redirect: 'manual'`. | `sof-js/tests/server/` |
| 7 of those 11 files rely on a stored `patient_demographics` view or on known Synthea patient ids. | grep |
| 3 of the 11 files read the request log of a **mock terminology server** (33 references to `tx.requests`). The server under test is started with `terminologyServerUrl: tx.url` and an `exportDir`. | `helpers.js`, grep |
| `$sql-run` accepts an inline ViewDefinition (`subjectResource`) with inline data (`resource`, a Bundle is unwrapped). | `sqlRun.test.js` around line 493 |
| 13 implementations are listed, all 13 with a `testResultsUrl` they host themselves; the report site fetches them in the browser. | `test_report/public/implementations.json`, `Impls.svelte` |
| In fhir262 the SQL on FHIR interface already ended up as one method, `request(method, pathOrUrl, opts)`, with a comment that `Rest` hides the headers the tests need. | `fhir262/interfaces/sof.ts` |

Not checked: `~/fhir-tx-ecosystem` is not on this machine. What I say about the
terminology suite below is from memory. I also did not reproduce the "two
copies of the SDK" problem described in §2.6; it is a known hazard, not a
measurement.

## 2. Critique of the current direction

The k6 shape is right: own runner, plan known before any server, context
instead of globals, one process for the whole matrix. The folder conventions
are good. These are the weak spots.

### 2.1 The adapter sits between the test and the server being graded

`sof.sqlExport(...)` is implemented by `fhirtone/servers/<server>/<module>.ts`
when the vendor ships one. That code can normalise rows, retry, or call a
private API, and the cell still shows "pass". The v1 `run.json` had an
`adapter` field per cell; the v3 page's summary of the result line (`module,
server, test id, status, anchors, checks, ms, message`) does not list one. For a matrix whose point is "who conforms to the spec", the reader
must at least see that, and the protocol tests must not be replaceable at all.

### 2.2 The matrix has a third dimension

Every JSON case file lists FHIR versions. A product may serve R4 and R5 on
different base URLs. The result key `(module, test, server)` cannot hold both.
The docs mention `fhirVersion` only inside capabilities.

### 2.3 Tests need more from a server than data

Three server test files assert what the server asked its terminology server.
That only works if the server under test can be pointed at a mock. A context of
`{ sof, http, data }` has no place for this. Against a remote vendor server
those tests can only be `unsupported`, unless the server folder can say "I can
be configured with a terminology URL" and the runner provides one.

Seven files assume a preloaded dataset (a stored view, known patient ids).
`setup` calling `sof.load(fixtures)` then requires every server to accept
ViewDefinition and Library resources and 100 Synthea patients on each run.

### 2.4 The existing federation is not mentioned

Thirteen implementations already publish results, each from its own runner.
Several are libraries rather than FHIR servers (Pathling describes itself as a
view runner for Apache Spark; one entry is named "SAS (Python Library)"). A
runner that needs a TypeScript adapter or an HTTP endpoint gives them no path.
Neither `ARCHITECTURE.md` nor the canvas pages mention `implementations.json`
or `testResultsUrl`.

### 2.5 Coverage will be noisy

- The statement list has no actor and no "testable" flag. Statements about
  authors will sit in "uncovered" forever.
- Anchors are per test. A protocol test with five checks covers five
  statements; if one check fails, all five show as failing.
- A failed MAY or SHOULD is not the same as a failed SHALL, and 47 statements
  are SHOULD-only or MAY-only.
- Four SHALL NOT statements have an empty `conformance` and are marked only by
  an extension. A coverage tool that filters on `conformance` will drop them.
- A server that declares nothing in its CapabilityStatement gets
  `unsupported` everywhere and no failures. The matrix needs the denominator
  ("40 passed, 140 unsupported") and named levels to compare like with like.
  The `shareable` / `experimental` tags are the natural first levels.

### 2.6 Sources: a second package manager, and code from many repos in one process

- `fhirtone.lock` plus a `github:` / `npm:` fetcher repeats what `bun add`
  already does, including sha pinning and integrity.
- Whoever fetches, a source that *starts* a server needs its own dependencies
  installed. For `sql-on-fhir.js` they are in a nested `package.json` and are
  not installed today.
- If a module resolves `fhirtone` to its own copy, its `test()` calls register
  into a different registry than the runner's. Unverified, but this is the
  usual dual-package problem. The SDK should be a peer dependency and keep its
  registry on `globalThis` with a version check.
- "Tests never see a URL or token" holds only for honest tests. Test code from
  repo X runs in the process that holds `<SERVER>_TOKEN` for server Y and can
  read `process.env`. That matters once a hub re-runs vendor code to "verify"
  it.

### 2.7 Smaller points

- Test id = file + describe path + title. Renaming a title breaks history.
  Allow an explicit `id`.
- "Latest result per (module sha, test, server)" makes every self-reported
  column stale the moment the module gets a new commit. See open question 3.
- The import phase must be pure, or "plan without servers" is false. The
  runner should hash the plan and fail if a worker registers a different one.
- "expect taken from the jest `expect` package" is unnecessary: `bun:test`'s
  `expect` works outside the runner.

## 3. Options

The options differ in one question: **what is the stable contract** between
people who write tests and people who own servers. Code samples are sketches
and were not run.

### Option 1 — Typed-port runner (the current direction)

**Core idea.** The contract is a TypeScript interface per module
(`SofServer`). Every server gets an adapter that implements it; tests call the
interface.

- **Discovery.** `fhirtone/<module>/*.test.ts`; import registers tests.
- **Binding and hiding.** Runner picks `servers/<server>/<module>.ts`, else the
  module's `http.ts`; passes the result as `ctx.sof`. Protocol tests use a
  separate `ctx.http`.
- **Several repos.** `sources` list, union of folders, `fhirtone.lock`.
- **Conventions vs config.** Folder names are the schema; config lists sources.
- **Storage.** `run.json` + `results.ndjson` per run, matrix is a fold.

```ts
// fhirtone/sql-on-fhir/interface.ts
export interface SofServer {
  load(resources: Resource[]): Promise<void>;
  runView(view: ViewDefinition, resources?: Resource[]): Promise<Row[]>;
  sqlExport(p: ExportParams): Promise<{ outputs: { name: string; format: string }[] }>;
}
// fhirtone/sql-on-fhir/export.test.ts
test("ndjson when _format is omitted", { anchors: ["exp-6"] }, async ({ sof, data }) => {
  const r = await sof.sqlExport({ subjects: [data.views.patients] });
  expect(r.outputs.map(o => o.format)).toEqual(["ndjson"]);
});
// fhirtone/servers/acme/sql-on-fhir.ts — vendor implements SofServer
export default (env): SofServer => ({ /* load, runView, sqlExport */ });
```

**Pros.** Best typing and readability. Libraries with no HTTP surface plug in
directly. Vendors can use fast private loaders.
**Cons.** Each module needs an interface designed up front; it becomes a second
spec. Two families of tests (semantic and protocol). The ~270 existing server
tests must be rewritten against the interface.
**Risks.** §2.1: the adapter can hide non-conformance. Adapters must be written
in TypeScript.

### Option 2 — Wire-first runner

**Core idea.** The contract is the spec's own wire protocol. Tests get an HTTP
client bound to the server by the runner. A server folder may only describe the
environment. Nothing server-supplied runs between a test and the request.

- **Discovery.** Same as Option 1.
- **Binding and hiding.** `ctx.http` takes relative paths; the runner adds base
  URL and auth and records every exchange. Absolute URLs returned by the server
  (status, result, output locations) are followed as given, with auth sent only
  to the server's own origin. Typed helpers are module code over `http`.
- **In-process speed.** Not needed as a separate adapter kind. The reference
  server starts on a free port in its `start()` hook; the loopback cost is
  about 54 µs per request.
- **Environment.** A server declares what it can do beyond the spec: `load`,
  `reset`, `start`, preloaded `datasets`, and `accepts` for things the runner
  can provide (a mock terminology server). Tests ask with `requires`.
- **Several repos, conventions, storage.** As in Option 1, plus a stored HTTP
  trace for each failed test, with secrets redacted.

```ts
// fhirtone/sql-on-fhir/client.ts — module-owned, servers cannot replace it
export const sofClient = (http: Http) => ({
  run: (view: ViewDefinition, resources: Resource[]) =>
    http.post("/$sql-run", parameters([
      { name: "subjectResource", resource: view },
      ...resources.map(resource => ({ name: "resource", resource })),
      { name: "_format", valueCode: "json" },
    ])),
});

// fhirtone/sql-on-fhir/views.test.ts — the 144 JSON cases, no fixture loading
for (const file of caseFiles) for (const c of file.tests)
  test(`${file.title}/${c.title}`, { requires: c.tags, variants: file.fhirVersion },
    async ({ http }) => {
      const res = await sofClient(http).run(c.view, file.resources);
      expect(await res.json()).toEqual(c.expect);
    });

// fhirtone/sql-on-fhir/export.test.ts
test("async export", { id: "export-async", requires: ["op:sql-export", "dataset:synthea-100"] },
  async ({ http, check }) => {
    const kick = await http.post("/$sql-export", body, { headers: { Prefer: "respond-async" } });
    check(kick, { "kick-off is 202 with Content-Location": k => k.status === 202 && k.headers.has("content-location") });
    const done = await http.pollUntilDone(kick.headers.get("content-location")!);
    check(done.manifest, { "[exp-6] output is ndjson when _format is omitted": m => formats(m).every(f => f === "ndjson") });
  });

// fhirtone/servers/sof-js/server.ts — a server we can start ourselves
export default {
  datasets: ["synthea-100"],
  accepts: ["tx-mock"],
  async start({ provided }) {
    const srv = await startServer({ port: 0, terminologyServerUrl: provided["tx-mock"].url });
    return { url: `http://localhost:${srv.address().port}`, stop: () => srv.close() };
  },
};

// fhirtone/servers/aidbox/server.ts — URL and token come from AIDBOX_URL / AIDBOX_TOKEN
export default {
  isolation: "tenant",
  load: (resources, { http }) => http.post("/", transactionBundle(resources)),
};
```

**Pros.** What is graded is exactly what the spec standardises. One family of
tests. The existing server tests port almost mechanically (replace
`fetch(base + path)` with `http`). A failure comes with the exact request and
response. Any language can be put under test: a library needs a small HTTP shim
in its own language, not a TypeScript adapter. Secrets can later be kept out of
the test process entirely by moving the client behind a local proxy.
**Cons.** Tests are a little more verbose without good helpers. A library with
no server must write a shim. Whatever the spec leaves open (loading, reset)
still needs server code, so "no adapter" is not literally true.
**Risks.** Specs whose conformance is defined over a function, not over HTTP.
Output files on another origin (presigned URLs) need careful auth handling.
The `accepts` / `requires` vocabulary can grow into its own mini-language.

### Option 3 — Suite as a library (no central runner)

**Core idea.** The contract is an npm package. A module exports a suite; each
server repo adds one test file that calls it under `bun test`. This is the
pattern of `promises-aplus-tests`: the implementer runs the kit.

- **Discovery.** By `import`. The suite registers into its own registry (it
  has to: `bun:test`'s `describe` cannot be called outside the runner), and a
  bridge replays it into `bun:test`.
- **Binding and hiding.** The vendor's file passes URL and token; tests see
  only the context.
- **Several repos.** Ordinary dependencies; `bun.lock` pins shas.
- **Conventions vs config.** No fhirtone config at all.
- **Storage.** Each repo's CI writes `results.ndjson`; a matrix needs the
  federation of Option 4.

```ts
// package "@sql-on-fhir/conformance" — index.ts
export default suite("sql-on-fhir", ({ test }) => {
  test("ndjson when _format is omitted [exp-6]", async ({ http }) => { /* ... */ });
});

// vendor repo — conformance.test.ts
import { run } from "fhirtone/bun";
import sof from "@sql-on-fhir/conformance";
import tx from "@hl7/tx-conformance";
run([sof, tx], { url: process.env.ACME_URL!, token: process.env.ACME_TOKEN });
// $ bun test   → .fhirtone/results.ndjson
```

**Pros.** Smallest thing to build. Watch mode, filters and IDE support come
from `bun test`. Fits a vendor's CI with no new tool. No source resolver.
**Cons.** No single run across servers and no single report; each vendor picks
its own module version. `ARCHITECTURE.md` §12 says `bun test` has no reporter
API that carries metadata (I did not recheck this).
**Risks.** The matrix depends on every vendor wiring CI correctly. It gives up
the "one command, many servers, one report" requirement.

### Option 4 — Results-first federation

**Core idea.** The contract is two files: a **plan** (test ids, digests,
anchors, variants, generated from a module without any server) and a
**results** format. Any runner in any language may produce results against a
plan. The matrix is built from a registry of result URLs. fhirtone ships one
reference runner, a validator for results, and the matrix builder.

- **Discovery.** `fhirtone plan` writes `plan.json`, published with each
  module version.
- **Binding and hiding.** The runner's own business. The Bun runner can be
  Option 1 or 2.
- **Several repos.** The registry lists servers and where their results live,
  like `implementations.json` today.
- **Conventions vs config.** One registry file per matrix.
- **Storage.** Static files at the owners' URLs; the builder fetches, checks
  them against the plan, folds, renders. No hub is required.

```jsonc
// plan.json
{ "module": "sql-on-fhir", "version": "7fba790",
  "tests": [{ "id": "basic/basic attribute", "digest": "sha256:…",
              "kind": "view-case", "requires": ["shareable"], "variants": ["4.0.1", "5.0.0"] }] }

// results.ndjson — one line per test × variant × server
{"module":"sql-on-fhir","plan":"sha256:…","test":"basic/basic attribute","variant":"4.0.1","server":"pathling","status":"pass","ms":3}

// matrix.json — the registry
{ "servers": [{ "id": "pathling", "results": "https://pathling.csiro.au/test-reports/v9/sof-test-results.json" }] }
```

**Pros.** The 13 existing implementations keep working; they need a converter,
not a rewrite. No hosting. Non-JS implementations are first-class. The
per-test digest solves staleness: a result stays valid while the test's digest
is unchanged.
**Cons.** Only data-driven cases are portable to foreign runners; code tests
(async protocol) are not. Results are self-reported.
**Risks.** Foreign runners compare rows differently (ordering, number types),
so the plan needs a written comparison rule. Without a reference re-run, a
matrix is a list of claims.

### Comparison

| | 1 Typed port | 2 Wire-first | 3 Suite as library | 4 Results-first |
|---|---|---|---|---|
| Stable contract | TS interface per module | the spec's HTTP | npm package | plan + results files |
| Code between test and server | adapter (may be vendor's) | none for requests | none | runner's choice |
| One run, many servers, one report | yes | yes | no | by merging |
| Non-JS implementations | TS adapter needed | HTTP shim | no | yes, own runner |
| Port of ~270 existing server tests | rewrite | near-mechanical | near-mechanical | not applicable |
| Reuse of 13 published result sets | no | no | no | yes |
| Work per new module | design an interface | write helpers | write helpers | write a plan generator |
| What we build | runner, resolver, adapters | runner, resolver, env hooks | bridge to `bun test` | formats, validator, matrix |

## 4. Recommendation

**Option 2 as the runner, with Option 4's plan and result files as the
published contract.** Concretely, relative to the v3 canvas page:

1. Keep: own runner, two phases, context, `expect` + `check`, the folder
   conventions, the `sources` list, `run.json` + `results.ndjson`.
2. Replace `interface.ts` + `http.ts` + vendor `<module>.ts` with
   `client.ts` (module helpers over `http`) and environment hooks in
   `servers/<server>/server.ts`. Tests always go through the runner's client.
3. Allow one labelled exception: a module may declare a *library port*, a
   single function such as `runView(view, resources)`, for implementations with
   no HTTP surface. Cells that use it show `via: library` in the matrix. This
   is the part of Option 1 worth keeping.
4. Emit `plan.json`; add `variant` and a per-test `digest` to the result key;
   ship an importer for the current `test-results.json` files so the first
   matrix already has 13 columns for the ViewDefinition cases.
5. Put anchors on checks and titles as `[exp-6]`; take severity from the
   statement's verb (SHALL fail, SHOULD warning, MAY informational); add a
   small overrides file per module to mark statements as not testable or not
   about servers.
6. Implement `sources` by generating a `package.json` under `.fhirtone/` and
   letting Bun install it; `bun.lock` is the lock file.
7. Use `expect` from `bun:test`; do not add the jest package.

This is a judgement, not a measurement. It would change if most target
implementations turn out to be libraries with no HTTP surface and no wish to
write a shim; then the library port in point 3 becomes the main path and the
design drifts back to Option 1. Option 3 is worth offering later as a thin
convenience for vendor CI, not as the base.

## 5. Hardest open questions

1. **How much of the suite can run against a server we do not control?** Mock
   terminology server, preloaded datasets, export directories: today these are
   set when the reference server starts. Which of them become `accepts` hooks,
   and which tests are simply reference-only?
2. **Where is the line for server-supplied code?** Loading and reset are clearly
   allowed. Is request rewriting (a base path, an extra header) allowed? Is the
   library port allowed in a public matrix, and how is it shown?
3. **What makes a result still valid after the module changes?** A per-test
   digest is easy for JSON cases and unclear for code tests (helpers change
   without the test body changing). Without an answer, every module commit
   empties every self-reported column.
4. **Who owns the statement metadata?** Actor, testability and the
   anchor-to-check mapping are needed for honest coverage, and the generated
   `Requirements` resource has none of them. Is it an overrides file in the
   module, or does it go back into the IG source?
5. **Whose code may run with whose secrets?** One process holding every
   server's token runs tests from several repos. Is that acceptable for local
   runs only, and does a hub that "verifies" submissions ever run vendor code?

The terminology module will test these answers early. From memory (not checked
here), the `fhir-tx-ecosystem` suite is JSON request/response cases run by a
Java tester, which is close to Option 4's portable data cases.

## Round 2

Reply to the decision "server = admin interface as code + base URL" (2026-12-01). I agree with the split; refinements below.


### (a) Wrong / missing

1. Who calls what. start, stop, tenant, reset and useTerminology change state shared by all tests; called from tests they break parallel runs and shared servers. Let the runner call them; a test declares the need (isolation: "clean", satisfied by tenant or reset). Tests call only fixture methods: load, installPackage, module ones.
2. tenant() returns a new base URL, so the runner must rebind http.
3. Admin often needs another URL or credentials than the graded API: give admin methods their own client (<SERVER>_ADMIN_URL / _ADMIN_TOKEN).
4. useTerminology(url): a remote server cannot reach a mock on the runner's localhost. No reachable address means unsupported.
5. reset on a real server is destructive: require a tenant scope or explicit opt-in.
6. Report three reasons separately: no admin method (unsupported: env), not in CapabilityStatement (unsupported: declared), admin method threw (error, not fail).
7. Prefer in-spec data paths: the 144 view cases can send data inline in $sql-run and need no load.
8. FHIR version is missing: start({ fhirVersion }) or a URL per version.


### (b) Common vs module

Common = lifecycle and data: start/stop, tenant, reset, load, installPackage, useTerminology (borderline). Promote to common when a second module needs it.
SQL on FHIR: storeDefinition(view | library), because fhir262's notes say sof-js serves ViewDefinition/Library read-only, so subjectReference tests cannot create them over REST; plus dataset("synthea-100").
Terminology: which large code systems are installed (from memory; fhir-tx-ecosystem is not on this machine).
Namespace and type per module: server.sof.storeDefinition(), typed by fhirtone/sql-on-fhir/admin.ts.


### (c) Libraries

start() returning a local URL is fine: sof-js already has an HTTP server, and a loopback request cost about 54 µs in my measurement. For a library with no server, the shim is the graded API: keep its source in the server folder, mark the column "via: shim", and let it declare only the operations it implements, so protocol tests become unsupported instead of grading the shim.


### (d) Declaring needs

Static options on test, describe or file, inherited: needs: ["load", "sof.storeDefinition", "tx-mock"], isolation: "clean". Plan = needs against the keys present in the server object, computed offline. Spec capabilities (op:sql-export) resolve after /metadata, still before any test runs. Enforce it: ctx.server exposes only declared methods. Better default: declarative fixtures, uses: [dataset("synthea-100")], loaded once per scope by the runner.

Not run: none of this was prototyped. The 54 µs figure is the Round 1 measurement (one run, trivial handler).
