# Server interface

A server is a git repo with `fhirtone/servers/<id>/server.ts`. It tells fhirtone how to start the server,
how to talk to it, and how to do the few things FHIR does not standardise (wipe data, bulk load).

```ts
// src/types.ts
export interface ServerDef {
  title?: string;
  fhirVersion: string;
  /** Called by the runner once per run. Return the FHIR base URL. If absent, <ID>_URL env is used. */
  start?(): Promise<{ baseUrl: string }>;
  stop?(): Promise<void>;
  /** Extra headers for every request (auth). */
  headers?(): Record<string, string>;
  /** Called once in every process that talks to the server, before the first request: get a token etc. */
  login?(baseUrl: string): Promise<void>;
  admin?: ServerAdmin;
  /** Implementations of extensions this server supports (see "Extending" below). */
  ext?: Partial<ServerExt>;
}

/** Things the FHIR spec does not standardise. Every method optional. */
export interface ServerAdmin {
  reset?(): Promise<void>;
  load?(resources: Resource[]): Promise<void>;
  installPackage?(pkg: { name: string; version: string }): Promise<void>;
}

/** What server.ts gets when it exports a function instead of an object. */
export interface ServerEnv {
  dir: string;          // the server folder (docker-compose.yaml lives here)
  runId: string;
  log(msg: string): void;
  http(): Http;         // client with the server's auth, available after start()
}
```

## What tests need from a server

Tests do not call `ServerDef` directly. They get `server` — a bound HTTP client plus what the runner learned:

```ts
export interface BoundServer extends Http {
  id: string;
  fhirVersion: string;
  caps: Capabilities;            // parsed from GET /metadata
  admin: Required<ServerAdmin>;  // a missing method throws "gate the test with requires(...)"
  ext: ServerExt;                // extensions, see below
}

// Http — what `server` is underneath
interface Http {
  baseUrl: string;
  fetch(input: string | URL | Request, init?: RequestInit): Promise<Response>;   // full fetch
  call(method, path, body?, opts?): Promise<Res>;                                 // short forms
  callGET(path, opts?)   callPOST(path, body?, opts?)   callPUT(path, body?, opts?)   callDELETE(path, opts?)
}
```

`server.fetch` is the global `fetch` with three differences: a relative URL (`"Patient"`, `"/$export"`)
resolves against the base URL; the server's auth headers are added for its own origin only; redirects are
not followed unless `init.redirect` asks. Every call — `fetch` or `callX` — is recorded and shown on the test
page. Use `fetch` for anything the short forms do not cover: other methods (PATCH, HEAD), streams, form bodies,
polling a `Content-Location`, reading NDJSON.

| Need | Where it comes from | Used by | If missing |
|---|---|---|---|
| base URL | `start()` or `<ID>_URL` | every test | the whole server is `error` |
| auth | `headers()`, `login()` | every request | requests get 401 |
| capabilities | `GET /metadata` (CapabilityStatement) | `requires("interaction:…")`, `requires("search:…")`, `requires("op:…")` | test is `unsupported` |
| `admin.load` | server.ts | search suite fixtures, transaction tests | test is `unsupported` |
| `admin.reset` | server.ts | tests that need an empty server (type history) | test is `unsupported` |
| `admin.installPackage` | server.ts | nothing yet (profiles, IGs) | — |

The ported fhir262 suites use only HTTP (create / read / search / `$validate`) and need no `admin`.

## Who implements what

| Server | start/stop | headers | login | reset | load |
|---|---|---|---|---|---|
| aidbox | docker compose | Basic | — | — | transaction |
| hapi | docker compose | — | — | `$expunge` | transaction |
| medplum | docker compose | Bearer | PKCE login | — | — |
| msfhir | docker compose | — | — | — | — |
| candle | docker compose | — | — | — | — |

Last run: `admin.load` missing made 29–31 tests `unsupported` on candle, medplum and msfhir —
the whole fhir-search suite. A transaction Bundle with PUT, as in aidbox and hapi, would fix that.

## Extending: new kinds of tests

FHIR leaves many things to the server: how to put a ViewDefinition in place for SQL on FHIR, how to get at
the files of a bulk export, how to switch a tenant. A new area of tests adds its own contract instead of
growing the core interface.

1. **The contract** — a TypeScript interface added to `ServerExt` (module augmentation). It lives with the suite
   (or in a small shared package, e.g. `fhirtone-ext-sof`) — the core does not change:

   ```ts
   // fhirtone-suite-sof/fhirtone/lib/ext.ts
   declare module "fhirtone" {
     interface ServerExt {
       sof: {
         /** make a ViewDefinition available to $sql-run / $viewdefinition-run */
         installView(view: object): Promise<void>;
         /** run SQL against materialised views; servers without SQL leave this out */
         sql?(query: string): Promise<Record<string, unknown>[]>;
       };
     }
   }
   ```

2. **The server** implements what it can, under `ext`:

   ```ts
   export default defineServer(({ http }) => ({
     fhirVersion: "4.0.1",
     ext: {
       sof: {
         async installView(view) { await http().callPOST("/ViewDefinition", view); },
       },
     },
   }));
   ```

3. **The test** gates on it and calls it; a server without it gets `unsupported`, not `fail`:

   ```ts
   requires("ext.sof").describe("ViewDefinition run", () => {
     beforeAll(() => server.ext.sof.installView(patientView));
     test("[sof-run] $viewdefinition-run returns rows", async () => {
       const r = await server.fetch("ViewDefinition/$run", { method: "POST", body: JSON.stringify(params) });
       expect(r.status).toBe(200);
     });
     requires("ext.sof.sql").test("[sof-sql] rows are queryable", async () => {
       expect(await server.ext.sof.sql!("select count(*) from patient_view")).toHaveLength(1);
     });
   });
   ```

`requires("ext.<name>")` checks that the server has the extension; `requires("ext.<name>.<fn>")` checks one
method. Everything the spec does define (`$export`, `$sql-run`, polling, NDJSON) is plain HTTP through
`server.fetch` and gated with `requires("op:export")` from the CapabilityStatement — `ext` is only for the parts
outside the spec.

Bulk export, for example, needs no `ext` for the protocol itself: kick-off, polling and NDJSON are all
`server.fetch`. An extension only covers what differs per server — say `bulk.seed(resources)` to load a
large data set quickly, or `bulk.storage()` when output goes to a bucket instead of HTTP.

`admin` (reset, load, installPackage) stays as the shared, area-independent part. When an `ext` turns out to
be needed by most suites, it moves into `admin`.

## Lifecycle in a run

```
for each server:
  baseUrl = <ID>_URL ?? start().baseUrl
  login(baseUrl)                       # runner process
  caps = GET /metadata
  for each suite:
    bun test --preload preload.ts      # new process: server.ts loaded again,
                                       # login(baseUrl) again, server bound for tests
  stop()                               # only if we started it, unless FHIRTONE_KEEP
```

## Open questions

- **Version.** The version comes only from CapabilityStatement (`software.version`); Aidbox shows "?".
  A `version()` method, or the image tag from compose, would pin it.
- **Known limits.** A server cannot say "`:of-type` is off" except through CapabilityStatement.
  A `disabled: string[]` list of needs would make such tests `unsupported` instead of `fail`.
- **Fresh instance.** Ports are fixed (18080…18120). Several runs at once need free ports and their own
  compose project names.
- **load contract.** Must ids be kept? (Medplum rejects non-UUID ids, msfhir accepts them.)
  Either `load` returns an id map, or tests use ids the server accepts.
- **Two processes.** `server.ts` runs both in the runner and in each `bun test` process, so state
  (a token) is not shared; that is why `login()` runs per process.
