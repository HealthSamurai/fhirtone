# FHIRServer — the server interface

Status: **draft, agreed scope**. The methods below are the ones chosen from 40
candidates (see "Considered and not taken now"); [class servers and legacy compatibility](#class-servers-and-legacy-compatibility) compares the two adapter interfaces.

```ts
import { FHIRServer, server, getServer, requires, defineSuite } from "fhirtone";
```

| export | who uses it | what it is |
|---|---|---|
| `FHIRServer` | server authors | base class; a server is a subclass in `fhirtone/servers/<id>/server.ts` |
| `getServer(id?)` | tests, scripts, REPL | the server under test, or a named one, started if needed |
| `server` | test authors | the server under test — an instance of that subclass |
| `requires(...)` | test authors | gate a test or describe; unmet → **unsupported**, not **failed** |
| `defineSuite({...})` | suite authors | suite metadata, packages and data the suite needs |

## The whole interface

```ts
export abstract class FHIRServer {
  // ---- lifecycle
  start?(opts: StartOpts): Promise<void>;
  ready(opts?: { timeoutMs?: number }): Promise<void>;                  // default: poll metadata
  restart?(): Promise<void>;
  stop?(): Promise<void>;
  version(): Promise<{ name: string; version: string }>;                // default: CapabilityStatement

  // ---- requests
  abstract fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>;

  // ---- data
  truncate(types?: string[]): Promise<void>;                            // default: search + DELETE
  import(files: string[]): Promise<ImportResult>;                       // NDJSON files; default: transaction chunks

  // ---- packages
  installPackages(pkgs: Package[]): Promise<void>;                      // default: PUT conformance resources
  packages(): Promise<{ name: string; version: string }[]>;             // default: installed in this run

  // ---- FHIR interactions, exact: one request, full response. Never overridden.
  read, vread, create, update, patch, delete, search, history,
  transaction, batch, operation, capabilities

  // ---- resources: helpers for setup — resource or throw. A server may override.
  readonly resources: { create, read, update, delete, patch, search, transaction, operation };
}
```

Only `fetch` is required. Everything with a default works on any FHIR server out of the box; a server
overrides a method only to be faster or to use its own way.

## 1. Lifecycle

```ts
  /** Bring the server up: docker compose up, a process, a cloud instance. Log in if needed.
   *  Runner process, once per run. Leave it out when the server is already running somewhere.
   *  Does not wait — waiting is ready(). */
  start?(opts: StartOpts): Promise<void>;

  /** Resolve when the server answers FHIR requests; throw after timeoutMs (default 5 min).
   *  The runner calls it after start(), after restart(), and once for a server it did not start.
   *  Default: fetch("metadata") every 1 s until 200. */
  ready(opts?: { timeoutMs?: number }): Promise<void>;

  /** Restart keeping the data: settings read at startup, "data survives a restart" tests,
   *  packages that need a restart. The runner calls ready() after it. Gate with requires("restart"). */
  restart?(): Promise<void>;

  /** Tear down what start() made: containers, volumes, ports. Runner process, end of run.
   *  Not called with FHIRTONE_KEEP=1 — to look at a failed run. */
  stop?(): Promise<void>;

  /** Name and version for the report and the history ("broke in 8.2").
   *  Default: CapabilityStatement.software. Override when metadata does not tell (image tag, /health). */
  version(): Promise<{ name: string; version: string }>;

interface StartOpts {
  /** Free host port picked by the runner; publish the FHIR endpoint on it. More ports (database, UI) —
   *  port+1, port+2…: the runner reserves a block of 10. */
  port: number;
  /** Unique per run; the docker compose project name, so parallel runs don't collide. */
  runId: string;
  /** The server folder (docker-compose.yaml lives here). */
  dir: string;
  log(msg: string): void;
}
```

Order in a run:

```
start(opts)? → ready() → version() → for each suite: [packages, data, tests; restart()? → ready()] → stop()?
```

If `start()` or `ready()` throws, every test of that server is **error** with that message.

### How the instance gets into the tests

`start()` runs once, in the runner. Tests run in other processes (one `bun test` per suite). fhirtone carries
the server over by its **fields**: after `start()` it saves the instance's own fields as JSON (`this.base`,
`this.token`…), and in each test process makes a new instance and puts them back. Whatever `start()` writes to
`this` is there in the tests. Keep fields plain data; a field that cannot be JSON is not carried over.
Without `start()` (server already running) the class sets its fields itself, e.g. from env.

## 2. fetch — raw and auth-agnostic

```ts
  /** Exactly the JS fetch: same arguments, same Response, same behaviour (redirects followed unless
   *  init.redirect says otherwise, errors thrown the same way). Only two things are the server's:
   *  - where a relative URL points: "Patient/1", "metadata", "$export" resolve against the server's FHIR base,
   *    as a browser resolves them against the page; absolute URLs are sent as is;
   *  - auth: added inside, the caller never sees it.
   *  Nothing else changes the request or the response: no retries, no body rewriting. */
  abstract fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
```

fhirtone knows nothing about base URLs, tokens, cookies, mTLS or tenants — that all lives in the server's
`fetch`. Around it fhirtone only:

- **records** every call (request, response, time; credentials masked) for the test page — by wrapping the
  method, so a server cannot forget;
- reads **CapabilityStatement** through `fetch("metadata")` for `requires()`.

`resolve(base, input)` is an exported helper: relative URL → base + path, absolute unchanged.
A relative URL works for a string or `URL`; `new Request("Patient/1")` needs a full URL — that is JS.

## 3. Data

```ts
  /** Delete all resources of the given types, with their history. No types → everything.
   *  Returns when the data is gone from read, search and history.
   *  Default: search each type and DELETE every hit, then $expunge if the server has it — slow, but works.
   *  Override with the fast path: Aidbox TRUNCATE, HAPI $expunge, conditional DELETE. */
  truncate(types?: string[]): Promise<void>;

  /** Load resources with stable FHIR ids. Local paths/globs, HTTP(S) and pinned Git sources are supported. */
  import(files: string[]): Promise<ImportResult>;
  protected putAll(resources: Resource[]): Promise<void>;  // commit one chunk; throw on failure
  onImportWrite?(type: string, id: string): void;           // runner callback after a committed write
  cleanupResource(type: string, id: string): Promise<void>; // default: DELETE Type/id

interface ImportResult {
  count: number;
  /** When the server assigns its own ids (Medplum): "Patient/pt-1" → "Patient/0193…". */
  ids?: Record<string, string>;
}
```

**Current adapters.** Aidbox and the HAPI legacy wrapper use the default importer: it resolves files,
validates ids, and calls `putAll` with at most 500 resources at a time. Each chunk is a FHIR transaction
of PUTs to `Type/id`. A failed chunk does not undo earlier commits. Completion means the writes
succeeded, not that every server's search index has caught up; poll search with `ctx.eventually` if needed.

Prefer overriding `putAll` rather than `import`: the base importer then handles source resolution,
validation, and `onImportWrite` after each successful chunk. **sof-js** does this because it has no HTTP
create/update API: it writes `(id, resource)` into per-type SQLite tables inside a transaction, and
`cleanupResource` deletes the tracked row by primary key. Startup makes a private database copy;
for an already running server set `SOFJS_URL` and `SOFJS_DB` to its actual database path.

If an adapter replaces `import` entirely, it must report each actual stored `(type, id)` using
`this.onImportWrite?.(type, id)` after commit, including successful writes before a later failure.
Returning a count or an id map alone does not register cleanup. Native suites clean created and imported
ids together; use `cleanup: false` or `FHIRTONE_KEEP=1` to preserve data. Never use fixture imports to
overwrite data you need to keep: DELETE does not restore a previous version.

```ts
fixtures: { linked: { import: ["data/organizations.ndjson", "data/patients.ndjson"] } }
```

Paths here are relative to the suite directory. See [fixture source syntax](design.md#import-sources)
for Git refs and cache behavior. `bun src/cli.ts caps --against sof-js` starts the class server, waits
for readiness, prints its CapabilityStatement and stops it. Add a suite name to compare requirements.

A single resource a test needs on the way is not an import — `server.resources.create(…)`.

## 4. Packages

```ts
  /** Install IG packages (profiles, extensions, value sets, search parameters) so the server validates
   *  against them and supports their search parameters. Several at once: dependencies resolved together,
   *  at most one restart. Already installed (same name@version) → skipped. Returns when in effect.
   *  Default: download from packages.fhir.org with dependencies and PUT the conformance resources
   *  (StructureDefinition, ValueSet, CodeSystem, SearchParameter…) through fetch.
   *  Override with the server's way: Aidbox package install, HAPI npm loader, a config + restart(). */
  installPackages(pkgs: Package[]): Promise<void>;

  /** Packages on the server now. Used to skip what is there, for requires("package:…") and in the report.
   *  Default: what installPackages() put in during this run, plus the core package of the FHIR version. */
  packages(): Promise<{ name: string; version: string }[]>;

type Package =
  | { name: string; version: string }      // "hl7.fhir.us.core", "6.1.0" — packages.fhir.org
  | { tgz: string };                       // a local .tgz or a URL
```

Usually declared by the suite. Before it runs on a server, the runner compares with `packages()` and installs
what is missing; if that throws, the suite's tests are **unsupported** ("cannot install …"), not failed:

```ts
// suite.ts
export default defineSuite({
  title: "US Core 6.1.0",
  packages: [{ name: "hl7.fhir.us.core", version: "6.1.0" }],
  data: ["data/*.ndjson"],                   // imported after the packages
});
```

## 5. FHIR interactions — two layers

A test either **checks** an interaction (status, headers, OperationOutcome) or just **uses** one to get
somewhere (a search test that needs three Patients). Two layers, same names. The short name is the exact
one: in a conformance toolkit the default must be the call we measure.

### Exact — `server.create(…)` — the interaction as the spec defines it

One request, the full response, nothing thrown on 4xx/5xx, **never overridden** by a server.

```ts
  server.read(type, id, opts?)                 server.vread(type, id, vid, opts?)
  server.create(resource, opts?)               server.update(resource, opts?)
  server.patch(type, id, patch, opts?)         server.delete(type, id, opts?)
  server.search(type | null, params?, opts?)   server.history(type?, id?, params?, opts?)
  server.transaction(bundle, opts?)            server.batch(bundle, opts?)
  server.operation(name, { type?, id?, params?, method? }?, opts?)
  server.capabilities(opts?)
  // → FHIRResponse { status, headers, body (parsed JSON or null), text, response }
  // opts.headers: Prefer, If-Match, If-None-Exist, Accept…
```

### Resources — `server.resources.create(…)` — when the interaction is not the point

```ts
  server.resources.create<T>(resource: T): Promise<T>               // the stored resource, with id and meta
  server.resources.read<T>(type: string, id: string): Promise<T>
  server.resources.update<T>(resource: T): Promise<T>               // PUT by id
  server.resources.delete(type: string, id: string): Promise<void>  // already gone is fine
  server.resources.patch<T>(type: string, id: string, patch: unknown): Promise<T>
  server.resources.search<T>(type: string, params?: SearchParams): Promise<T[]>   // matches; follows next
  server.resources.transaction(entries: Resource[] | Bundle): Promise<Bundle>
  server.resources.operation(name: string, at?: { type?: string; id?: string; params?: unknown }): Promise<any>
```

- Return the resource; **throw** on non-2xx with status and OperationOutcome text:
  `create Patient: 422 — Patient.name: minimum required = 1`. Thrown in setup, the tests are **error**,
  not **fail** — the feature under test was not reached.
- **A server may override them** — the internals do not matter here. Default: the exact call above.

| | `server.create` | `server.resources.create` |
|---|---|---|
| returns | `{ status, headers, body, text }` | the resource |
| on 4xx / 5xx | returns it → the test checks it | throws → test **error** |
| server may override | no | yes |
| use for | the interaction under test | setup, fixtures, steps on the way |

Below both — `server.fetch(…)`. Every call on every layer is recorded.

## 6. Tests

```ts
import { test, expect, beforeAll } from "bun:test";
import { server, requires } from "fhirtone";

test("[http-create] create returns 201 with Location", async () => {
  const r = await server.create({ resourceType: "Patient" });
  expect(r.status).toBe(201);
  expect(r.headers.get("location")).toMatch(/Patient\/[^/]+\/_history\/1$/);
});

requires("search:Patient.family").describe("string search", () => {
  beforeAll(async () => {
    await server.truncate(["Patient"]);
    await server.import(["data/patients.ndjson"]);
  });
  test("[search-string] family=smi finds exactly 2", async () => {
    expect(await server.resources.search("Patient", { family: "smi" })).toHaveLength(2);
  });
});

requires("restart").test("[persist] data survives a restart", async () => {
  const pt = await server.resources.create({ resourceType: "Patient" });
  await server.restart();
  expect((await server.read("Patient", pt.id!)).status).toBe(200);
});
```

## 7. requires()

| need | met when |
|---|---|
| `interaction:Patient.create` | CapabilityStatement lists `create` on Patient |
| `search:Patient.family` | CapabilityStatement lists the search param |
| `op:export` | CapabilityStatement lists the operation |
| `restart` | the server class has `restart()` |
| `package:hl7.fhir.us.core@6.1.0` | `packages()` lists it, or `installPackages` put it in without error |
| `sof`, `sof.sql`, `smart` | the server has the area / that method of it (§8) |
| `browser` | Playwright is available in this run |
| `person` | the run is interactive (UI, watch, `--interactive`) |

## 8. Areas — growing the interface for new kinds of tests

What the spec defines needs nothing new: `$export`, polling, NDJSON, `$sql-run` are `server.operation` /
`server.fetch`, gated with `requires("op:…")`. An area is only for what differs per server and is outside the
spec — put a ViewDefinition in place, read export files from a bucket. It is one field, typed by the area:

```ts
declare module "fhirtone" {
  interface FHIRServer {
    sof?: { installView(view: object): Promise<void>; sql?(q: string): Promise<unknown[]> };
  }
}
```

The server sets `sof = { … }`; tests use `server.sof!.installView(…)` under `requires("sof")`.

## 9. Examples

```ts
// the simplest server: already running, no auth
export default class Candle extends FHIRServer {
  base = process.env.CANDLE_URL ?? "http://localhost:18100/fhir/r4";
  fetch(input: RequestInfo | URL, init?: RequestInit) {
    return fetch(resolve(this.base, input), init);
  }
}
```

```ts
// a container, a login, its own import
export default class Medplum extends FHIRServer {
  base = "";
  token = "";

  async start({ port, runId, dir }: StartOpts) {
    await compose(dir, "up", { project: runId, env: { PORT: port } });
    this.base = `http://localhost:${port}/fhir/R4`;
  }
  async ready(opts?: { timeoutMs?: number }) {
    await super.ready(opts);
    this.token ||= await pkceLogin(this.base);
  }
  async stop() { await compose(this.dir, "down"); }

  fetch(input: RequestInfo | URL, init?: RequestInit) {
    const req = new Request(resolve(this.base, input), init);
    req.headers.set("authorization", `Bearer ${this.token}`);
    return fetch(req);
  }

  // Medplum assigns its own ids: import by conditional create on identifier, return the id map.
  async import(files: string[]) { /* … */ return { count, ids }; }
}
```

## 10. Getting a server — `getServer()`, watch, REPL

Today `server` appears in a test by magic: the runner writes a cell file, starts `bun test --preload`,
the preload builds the instance and puts it in a global, and `import { server }` reads that global.
It only works under `fhirtone run`. One explicit function makes the same thing usable everywhere:

```ts
import { getServer } from "fhirtone";

/** The server under test. Resolution order:
 *  1. inside `fhirtone run` — the server of the current cell (as now);
 *  2. FHIRTONE_SERVER=hapi — that server from fhirtone.config.ts / registry, started if needed;
 *  3. getServer("hapi") — the same, explicitly.
 *  Cached per process: start() + ready() once; stop() on process exit unless FHIRTONE_KEEP. */
export function getServer(id?: string): Promise<FHIRServer>;

/** Same object, sync — for tests; resolved by the preload before tests start. */
export const server: FHIRServer;
```

That gives three ways to work, all on the same class:

**1. Plain `bun test` against one server — no runner.**

```
FHIRTONE_SERVER=hapi bun test fhirtone/suites/fhir-crud --preload fhirtone/preload
```

**2. Watch.** Edit a test or `server.ts`, see the result on one server in a second:

```
fhirtone watch fhir-crud --server hapi          # = bun test --watch, server stays up between reruns
fhirtone watch fhir-crud --server hapi -t "If-Match"
```

The server is started once (`start` + `ready`) by a small daemon and kept running; each rerun only
re-reads its fields. Results go to the store as a run marked `watch`, so the UI test page shows the
last exchanges live.

**3. REPL.** Poke a server by hand with the same API the tests use:

```
$ fhirtone repl --server medplum
medplum> await server.create({ resourceType: "Patient" })
{ status: 201, headers: …, body: { resourceType: "Patient", id: "0193…" } }
medplum> (await server.resources.search("Patient", { _count: 2 })).length
2
medplum> .exchanges          # last requests / responses, like on the test page
```

`getServer` makes 2 and 3 thin: watch is `bun test --watch` with `FHIRTONE_SERVER`, the REPL is a Bun REPL
with `server = await getServer(id)` in scope.

## 11. Browser and manual steps

Some tests cannot be pure HTTP: SMART app launch (log in and approve on the server's own page), a consent
screen, "the UI shows the patient's allergies", a step only a person can confirm. Two different things:

| | browser step | manual step |
|---|---|---|
| who does it | a script drives a browser (Playwright) | a person |
| example | log in on the authorize page, click Approve | "the app shows the allergy list", enter a one-time code |
| in CI | runs | cannot — test is **unsupported** ("needs a person") |
| per server | yes — every login page is different | no — the question is the test's |

### Browser: the test asks, the server knows its pages

The test decides *what* (authorize this launch); the server decides *how* on its own pages. So the
server-specific part is a method of the server, and fhirtone gives the browser:

```ts
// fhirtone
export function browser(): Promise<Page>;          // Playwright page; screenshots + trace recorded for the test page

// server.ts — area "smart"
smart = {
  /** Complete the authorize step for this URL on our login/consent page; return the redirect URL with the code. */
  authorize: async (url: string, user: { login: string; password: string }, page: Page) => {
    await page.goto(url);
    await page.fill("#email", user.login); await page.fill("#password", user.password);
    await page.click("text=Approve");
    return page.waitForURL(/code=/).then(() => page.url());
  },
};

// test
requires("smart", "browser").test("[smart-launch] standalone launch gets a token", async () => {
  const redirect = await server.smart!.authorize(authorizeUrl, testUser, await browser());
  const code = new URL(redirect).searchParams.get("code");
  const t = await fetch(tokenUrl, { method: "POST", body: new URLSearchParams({ code, … }) });
  expect(t.status).toBe(200);
});
```

`requires("browser")` is met when Playwright is available (locally, in CI with a browser image).
Every page step is recorded as a screenshot next to the HTTP exchanges.

### Manual: ask a person, remember the answer

```ts
import { ask } from "fhirtone";

requires("person").test("[ui-allergies] the app shows allergies", async () => {
  await server.resources.create(allergy);
  const ok = await ask.confirm("Open the patient chart. Is the peanut allergy shown?", { screenshot: true });
  expect(ok).toBe(true);
});

const code = await ask.text("Enter the one-time code sent to the test phone");
```

- **Where the question appears:** in the fhirtone UI (the run page shows it with buttons / a field) or in
  the terminal under `watch` / `repl`. The test waits; timeout → **error**.
- **`requires("person")`** is met only in an interactive run (`fhirtone run --interactive`, watch, UI).
  In CI these tests are **unsupported** with "needs a person" — never failed, never silently passed.
- **Answers are stored** with who, when, and the server version. On the next run the stored answer is
  reused while the server version is the same (an *attestation*), so a person answers once per version.
  The test page shows "passed — confirmed by niquola on 2026-12-02 for HAPI 8.8.0".
- **Status:** a test passed through a person's answer is **pass** with a `manual` mark, so the matrix can
  show automated and attested results apart.

### Order of preference

HTTP (`server.*`) → browser script → person. A suite should use a person only for what cannot be checked
otherwise; a browser step should live in the server (it is about that server's pages), not in the test.

## Considered and not taken now

From the 40 candidates (based on fhirtone needs and the 374 Aidbox tests in sansara):

| method | why not now |
|---|---|
| `settle()` | wait for the search index — use `ctx.eventually` if the server indexes asynchronously |
| `tenant(name)` | data per suite — `truncate` + `import` first; tenants later |
| `limits` / `features` | known limits — CapabilityStatement for now |
| `configure(settings)` | server modes — each server's settings differ; later |
| `as(user)`, `anonymous()`, `createUser`, SMART | access tests — an area when such a suite appears |
| `logs(since)`, `auditEvents` | observability — later; audit as an area |
| `sql`, `storage`, `inbox`, `mock`, `clock` | areas, when their suites appear |
| `snapshot/restore`, `exportAll`, `validate`, `health`, `metrics`, `secret`, `proxy`, `messaging`, `reset` | not needed, covered by others, or not a server concern |

## Class servers and legacy compatibility

All six shipped adapters (`aidbox`, `candle`, `hapi`, `medplum`, `msfhir`, `sof-js`) use `FHIRServer`. New adapters should export a class. **Keep `defineServer` and the legacy loader** for existing external adapters and the examples under `examples/fhirtone/servers/`; migrating the shipped registry does not remove that public API.

See the [live suite results for all six adapters](server-runs.md) for counts, unsupported features and fixture errors.

| legacy API | class API |
|---|---|
| `defineServer({...})`, `defineServer(env => ({...}))` | `class X extends FHIRServer` |
| fhirtone owns the HTTP client; server gives `baseUrl`, `headers()`, `login()` | server owns `fetch`; fhirtone wraps it to record |
| `start() → { baseUrl }`, fixed ports, `<ID>_URL` in the runner | `start({ port, runId, dir })` sets fields; `ready()`; runner picks ports |
| `callGET/POST/PUT/DELETE`, `call` → `Res` | `server.create…` → `FHIRResponse` (exact), `server.resources.*` (resource or throw), `fetch` |
| `admin.reset` | `truncate(types?)` with a default |
| `admin.load(resources[])` | `import(files)` — NDJSON files, with a default |
| `admin.installPackage` — no server has it | `installPackages(pkgs)` + `packages()`, defaults; `packages:` in suite.ts |
| `server.ext.sof`, `requires("ext.sof")` | `server.sof`, `requires("sof")` |

## Open questions

- **Data isolation between suites** — `truncate` is enough while suites run one after another on a server;
  parallel suites on one server need tenants.
- **Ids in tests** — with `import().ids`, tests must look ids up instead of hard-coding them. A helper
  `ref("Patient/pt-1")` that maps through the last import?
- **Several FHIR versions** — `start({ fhirVersion })`, one instance per version, a version axis in the matrix.
