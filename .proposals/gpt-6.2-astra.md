# fhirtone: three choices about who owns a test run

**Recommendation:** start with **A, a local runner with a frozen test plan**. Keep just two durable boundaries: a plan that says what will be tested, and results that say what actually happened. Borrow B's read-only observations for HTTP protocol tests and C's portable report envelope for vendor CI. Don't build an observation engine, a remote worker protocol, or a hub for v1.

This follows the two canvas proposals where they supersede `REQUIREMENTS.md` and `ARCHITECTURE.md`: `fhirtone run`, not `bun test --preload`, owns the verdict. The three options below differ in *what runs where*, not in flag spelling. All examples are illustrative API sketches, not existing code.

## A. Local runner, typed ports, frozen plan

**Idea.** A test is a function fhirtone invokes once per selected target. A module owns its test interface; a server provides it. There is no universal FHIR `Rest` abstraction. A terminology test might use `tx.validateCode`; a SOF test uses `sof.run`; a wire test gets a narrow `http` port.

**Discovery and binding.** Union the convention folders in `sources: ["github:FHIR/sql-on-fhir.js", "npm:@example/fhir-servers", "path:."]`. Colliding module or server IDs are an error, never an override by source order. Import sorted `fhirtone/<module>/**/*.test.ts` to register stable IDs, needs, and anchors, allowing loops over checked-in JSON. Freeze the resulting list before loading `servers/*/server.ts` or doing probes. Resolve vendor `<module>.ts` first, otherwise use the module's `http.ts` if a URL is configured; an incompatible vendor port version is a binding error, **not** silent HTTP fallback. Only the binder receives credentials. The worker opens a fixture lease for the requested isolation scope and injects `{sof, http, data}` as needed. Context injection decouples tests from transport; it isn't a security sandbox.

```ts
// tests repo: fhirtone/sql-on-fhir/export.test.ts
import { test, expect } from 'fhirtone';
test('export.default-format', { anchors: ['exp-6'], needs: ['sof.export'] },
  async ({ sof, data }) => {
    const result = await sof.export({ subjects: [data.patientView] });
    expect(result.outputs.map(x => x.format)).toEqual(['ndjson']);
  });
// same folder: module.ts — spec + contract; http.ts — standard HTTP binding
export default { spec: sofIg, requirements: fromNarrative, port: 'sof@1' }; // module.ts
// servers repo: fhirtone/servers/ref/sql-on-fhir.ts (no URL required)
export default provide('sof@1', ({ lease }) => localSof(lease));
// fhirtone/servers/ref/server.ts
export default { isolation: 'tenant', label: 'Reference library' };
```

**Storage.** One local `run.json` (locked sources, plan digest, selected rows/columns, target and isolation metadata) + `results.ndjson` (terminal outcomes keyed by run, module, test, server, attempt). Emit named `check` outcomes as evidence; failed required checks fail the row even when the callback returns normally. HTML, JUnit, and eventually `--out hub` are projections of the *same* local truth. A timeout/crash leaves a known row unfinished; it cannot erase it from the denominator.

**Benefits:** shortest path from an existing `.test.js`; in-process reference libraries remain fast; fixture sharing is explicit. **Costs/risks:** registration is arbitrary TS; a module singleton can leak across targets; a vendor adapter can accidentally implement the normative behavior being tested. Start with one execution worker per module × server, sequential tests within a fixture lease. Keep the planner free of ambient target secrets; re-register and compare plan digests if execution uses a fresh process. Workers isolate accidental state, not hostile code.

## B. Observe once, assess many statements

**Idea.** Split a *scenario*, which exercises a target and records observations, from *rules*, which inspect those observations. The matrix row is a rule, not a network transaction. One costly async export can supply evidence for several independent requirements. This is not a request scripting language or a mock server: scenarios and rules are plain TS, and the target must actually be exercised for a fresh conformance claim.

```ts
// IG repo: fhirtone/sql-on-fhir/export.test.ts
const exportJob = scenario('export.wire.v1', { needs: ['http', 'sof.export'] },
  async ({ http, data }) => observeExport(http, data.request)); // collects actual wire facts
rule(exportJob, 'kickoff.status', ({ kickoff }) => expect(kickoff.status).toBe(202));
rule(exportJob, 'default-format', { anchors: ['exp-6'] }, ({ outputs }) =>
  check(outputs, { 'format is ndjson': xs => xs.length > 0 && xs.every(x => x.format === 'ndjson') }));
// module.ts: module defines the observation schema, not the vendor
export default { spec: sofIg, observations: { 'export.wire.v1': ExportObservation } };
// vendor repo: fhirtone/servers/acme/server.ts — standard HTTP; no custom SOF adapter needed
export default { url: fromEnv('ACME_URL'), auth: bearerFromEnv('ACME_TOKEN') };
```

**Discovery/binding/composition.** Import modules offline to register a graph `scenario → rules → anchors`; reject rules referencing missing scenarios or schema versions. Sources and collision rules match A; config doesn't list rules. A standard module driver or a server-provided port is bound only to the scenario, never the rule. Other modules declare their own observation types. An in-process library produces semantic observations via its SOF port; it does not pretend to have emitted HTTP headers. An unsupported wire scenario produces explicit `n/a` or `unsupported` entries for all dependent rules, with one common reason.

**Storage.** Same run envelope, plus optionally sanitized, schema-versioned observations referenced by digest. NDJSON rows are rule × server, linked to the scenario/attempt. Reassessing retained evidence with a changed rule produces a separately labeled *reassessment* with both revisions, never a new live run. Default to bounded structured facts rather than storing FHIR payloads or capability URLs. With evidence retention off, there is no offline reassessment.

**Benefits:** a slow `$sql-export` need not run for every status/header assertion; the IG reviewer can see which precise observation supports a statement. **Costs/risks:** schema design and data handling become a product in themselves; rules sharing one flawed observation share one blind spot. A missing `Content-Location` should fail the kickoff rule but leave completion rules **blocked**, not independently failed. Bad fit for interactive, stateful or negative tests requiring different stimuli. Use this selectively rather than requiring every module author to learn a graph API.

## C. Portable plan bundle, execution inside each vendor's CI

**Idea.** The coordinator never opens a target connection. It exports a versioned *test bundle* containing locked modules, fixtures, offline plan and runtime/SDK constraints. Each server owner runs a local command against that bundle and returns a result shard. The same protocol can be used entirely on one laptop: compile once, execute against two local server packs, merge once. No queues, inbound ports or cloud account required.

```ts
// tests repo: fhirtone/sql-on-fhir/export.test.ts — portable code, no vendor dependency
export default suite(({ test }) => {
  test('default-format', { anchors: ['exp-6'], needs: ['sof.export'] }, async ({ sof, data }) => {
    expect((await sof.export({ subjects: [data.patientView] })).outputs[0].format).toBe('ndjson');
  });
});
// module.ts — may ship in the IG ahead of any server
export default { spec: sofIg, port: 'sof@1', fixtures: './fixtures' };
// private vendor repo: fhirtone/servers/acme/server.ts + sql-on-fhir.ts
export default { label: 'Acme staging', isolation: 'tenant' }; // server.ts
export default provide('sof@1', ({ secrets, lease }) => acmeSof(secrets, lease)); // sql-on-fhir.ts
```

**Discovery/binding/composition.** `fhirtone pack` discovers modules from locked Git/npm/path sources; snapshots assets and registers all test IDs without loading server code. `fhirtone exec <pack> --server acme` discovers the vendor's local server source separately, verifies runtime, bundle digest and port compatibility, and binds private adapters/secrets locally. Vendor need not publish a URL, source, or credential. `fhirtone run` is the all-local pack+exec+merge shortcut. Convention folders stay the default; only the list of sources and chosen targets differ between compiler and executor. Illustrative commands, not proposed MVP flags.

**Storage.** Each immutable shard references the bundle/plan digest, target identity, build, adapter revision, declared selection, and producing worker. `merge` joins by expected rows/targets; missing shards remain pending/not submitted, not unsupported. Never join unlike plan digests as one comparable matrix. Show self-reported versus independently run in both HTML and hub (Bun + htmx/Postgres if useful); signatures can authenticate a submitter, not prove their server behaved honestly.

**Benefits:** works behind firewalls or with sensitive test environments; reproducible bundles let a WG publish exactly what vendors should run; retries or uploads do not redefine the plan. **Costs/risks:** expensive compatibility promise (Bun/platform, assets outside the repo, dependencies, native modules); stale or selective submissions; bundle and evidence provenance now matter on day one. Overbuilt unless independent vendor CI is the primary milestone.

## What the current direction still doesn't settle

1. **A declared capability is not the spec.** Distinguish *not applicable* (e.g. wire rules on a library), *optional feature not offered*, *required advertised feature missing*, *probe/setup error*, and *test observed a violation*. Unknown after failed metadata retrieval isn't unsupported. Specify how the selected conformance profile and statement obligations determine the outcome; don't let a missing flag turn a mandatory SHALL green.
2. **Counting anchors is not evidence of conformance.** Use `(canonical, version, statement key)`, not `[exp-6]` in isolation. Give reviewers two views: authoring coverage (zero linked tests is a visible gap among all 97 statements) and target evidence (applicable linked checks executed, failed, blocked or absent). 'All linked checks passed' is not 'the requirement is proven'; never let an empty set show green. Title/line number/JSON array position is not a durable test ID. Preserve upstream names where possible, and add an explicit alias or ID map where the upstream JSON has titles but no keys.
3. **Fixture scoping is part of the verdict.** The real SOF JSON files have file-level resources reused by case rows. The existing HTTP tests also use server boot, a fixed port and job polling. Don't translate their setup literally. For a shared target, a run tag alone cannot isolate a ViewDefinition scanning all Patients. Require a disposable namespace/sandbox for such tests, or record untestable with a reason; never reset an unowned system. Treat cleanup failure as its own run incident rather than changing a sound assertion into a spec failure.
4. **Sources-only is pleasant but not a reproducibility or trust boundary.** Git SHA doesn't pin a mutable sibling IG file, dirty local checkout, transitive dependency, or vendor software build. Record where the requirement inventory and JSON fixtures actually came from, content digests for local inputs, and runner/adapter/target versions. Discovery of an untrusted source runs arbitrary Bun code even without an injected server; make local trust explicit and never import vendor-uploaded TS into a public report hub. HTTP probes must handle authorized job links/redirection without automatically forwarding secrets cross-origin.
5. **'Latest' needs qualification.** A green re-run of one selected test must not paint a month-old full run green for a changed product. Default to a specific run/plan, show source, operator, product build, scope and time. Only offer cross-run comparison as an explicitly filtered history, with stale/incomplete cells visible. Retain the local report if an optional output sink fails; expose delivery failure separately.

## Decision and first proof

Build A. Keep exactly one verdict model. `bun test` compatibility may be added as a development shim, never a second route to reportable results. Treat the two-phase API as a *local* protocol first; remote submission can later consume identical rows without dictating how modules execute. Defer manifests, signing, Postgres and arbitrary plugin sinks until two independent implementers have produced comparable reports.

**Vertical slice to settle the design:** use the real `tests/basic.json` against an in-process reference and an HTTP implementation, plus one actual async export wire sequence on HTTP only. Put tests and server bindings in separate source roots. The acceptance artifact is one offline-discovered plan and one static matrix showing semantic results for both, wire `n/a` for the library, a deliberate wrong declared response as failure, and a probe outage as infrastructure error. Add one untested statement and interrupt one worker; both must still be visible. This slice tests the contract, not the dashboard.

**Four decisions needed before freezing the SDK:**

- Which judgments come from the IG/profile, the server's declared features, and the fixture environment respectively? Who can override them, and is that provenance visible?
- What is the smallest versioned SOF port that lets a vendor load fixtures efficiently *without* normalizing away incorrect server behavior? Which observations must come from the wire?
- What is the cheapest fixture lifetime that remains safe for cross-patient queries, parallel jobs and async cleanup on a shared installation?
- What minimum input and target identity makes two results comparable, especially for anonymous URLs, dirty local sources and vendor-only adapters?

## Round 2

**Keep the split.** Server code may arrange the experiment; it must not supply the observation being graded. `load` may seed Patients through a transaction before `$sql-run`; it must not stand in for the transaction under test. Let module authors share request builders, not vendor-specific response parsers. Give tests the raw HTTP status, headers and body, with redirects and retries off by default. Keep admin credentials separate from the test principal, or authorization tests will measure the wrong user.

**Keep common admin small and scoped.** The runner owns `start/stop` for managed targets and `tenant/release` for isolation. Tests get optional `load(resources)` and `installPackage(pinnedRef)` scoped to their lease; expose `reset` only on a disposable, owned namespace. Method presence alone doesn't guarantee safe isolation. Keep `useTerminology` in an optional dependency-wiring extension until two modules need the same semantics. A Synthea fixture implemented with `load` is module data, not a new server method. Good module-specific hooks are `sof.stageWarehouseSnapshot(ref)` and `tx.mountLicensedEdition(ref)` when ordinary FHIR seeding cannot do the job. `$sql-run` and `$expand` are never admin methods.

**Library:** yes to `start()` returning a ready loopback URL and a cleanup handle. Prefer the implementation’s shipped HTTP service. If a harness adds HTTP to a bare library, label the target *library + facade* and record both revisions. A correct `202` from a harness does not establish that the library implements async HTTP. Mark library-only wire claims not applicable rather than awarding passes.

**Planning:** use literal typed needs, e.g. `needs: ['admin.load', 'isolation.empty']`. Let fixtures contribute transitive needs. During offline discovery, enumerate exported method keys and declared isolation guarantees without starting the target or resolving credentials. A missing method gives `unsupported: admin.load`; an implemented method that throws gives a setup error. Unknown reachability or negotiated tenant rights remain pending until preflight. Keep spec obligations separate: an absent *required* endpoint fails the applicable profile, never becomes an admin skip. Restrict the test’s typed admin context to declared needs so undeclared calls surface during authoring.
