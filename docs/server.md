# Server adapters

A suite describes what FHIR requires. An adapter describes how to reach one implementation: its base URL, authentication, startup and any server-specific fixture operations. Tests use the same [suite context](testsuite.md) and [response patterns](match.md) on every adapter.

## `FHIRServer` contract

Default-export a subclass from `servers/<id>/server.ts`. Discovery constructs it with **no arguments** and sets `id` from the directory name. `fetch` is the only abstract method. An attach-only adapter can be this small:

```ts
import { FHIRServer, resolve } from "fhirtone";

export default class Sandbox extends FHIRServer {
  title = "Sandbox R4";
  base = process.env.SANDBOX_URL ?? ""; // supply the full FHIR base when running it
  fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    return fetch(resolve(this.base, input), init);
  }
}
```

| Member | Contract |
|---|---|
| `id`, `title?`, `base` | Machine id, human label, and (by convention, **not** a required `FHIRServer` field) FHIR base URL. The runner reads a string `base` for reports. |
| `fetch(input, init?)` | Return a Web `Response`, including on 4xx/5xx. `resolve(base, input)` keeps the base path for both `Patient/1` and `/Patient/1`; absolute URLs and `Request` inputs pass through. Preserve caller headers, method, body and abort signal. |
| `start?(opts: StartOpts)`, `stop?()`, `restart?()` | Async lifecycle hooks. `start` sets fields; it does not return a URL. An adapter that attaches should never tear down someone else's service. `restart` is optional, not part of a normal run. |
| `ready({timeoutMs?}?)` | Default polls `fetch('metadata')` until HTTP 200, at roughly one-second intervals, with a five-minute deadline. Override if readiness requires more. |
| `capabilities(opts?)`, `version()` | `capabilities` returns a `FHIRResponse` for `GET metadata`. `version` defaults to another metadata read; returns `{ name, version }` from `software` with fallbacks to `id` and `''`. The run's FHIR version comes from the statement's `fhirVersion`. |
| `subscriptionTopic?({ resource })` | Optional: create a SubscriptionTopic that fires when a resource of that type is created and return its canonical URL (R4 has no standard way). Gate: feature `subscriptionTopic`; used by `subscriptions-backport`. |
| `viewRun?({ view, resources, format })` | Optional, only for a server without `$sql-run`: run a ViewDefinition over inline resources its own way and return the raw response (rows as json, ndjson or csv). Gate: `op:sql-run or viewRun`; used by the `sql-on-fhir` engine tests. Aidbox maps it to the pre-ballot `ViewDefinition/$run`. |
| `import(files)`, `truncate(types?)`, `cleanupResource(type,id)` | Async setup and cleanup with REST defaults; see [Data](#3-data). **No class `reset()` hook** is called; use `truncate` for explicit destructive setup. |

### Lifecycle of a run

1. Discover the selected suites and servers; plan tests before starting a server. For each class server, if `start` exists the runner probes ten consecutive host ports and calls `start({ port, dir, runId, log })`. `port` is the first; `port+1` through `port+9` are available for sidecars. The probes close before startup: not a lasting reservation. `dir` is the adapter directory, `runId` is a sanitized server-prefixed Compose project name, and `log(msg)` writes to the run log.
2. The **adapter**, not the class runner, decides whether `<ID>_URL` means attach. Managed adapters call Compose only when there is no configured base. Attached adapters may still need authentication in `start`.
3. Runner awaits `ready()`, reads `capabilities()` (HTTP 200 and a FHIR resource body), parses it, then calls `version()`. Run selected suites sequentially against that instance. A server that fails to start or supply usable metadata gets errors, not a row of unsupported tests.
4. Clean tracked writes at the end of each native cell. In `finally`, if `start` was attempted, call `stop` when implemented, including after failed startup/readiness. `FHIRTONE_KEEP=1` suppresses that stop and native cleanup, not explicit fixture truncation. No automatic full reset between tests or suites.

### Requests a suite sees

`read`, `vread`, `create`, `update`, `patch`, `delete`, `search`, `history`, `transaction`, `batch`, `operation` and `capabilities` use `this.fetch`. So does `request(method, url, body?, opts?)`. They return `{ status, headers: Headers, text, body, response }`; `body` is parsed JSON or `null`. Use interactions, not throwing helpers, when checking errors. For example:

```ts
ctx.match(await ctx.server.read("Patient", missingId), { status: 404 });
```

`server.resources.create/read/update/delete/search/transaction/operation` are conveniences for setup. They check the HTTP result; `delete` accepts 404/410 and `search` follows `next` for match entries (rejects cycles and incomplete results at the 100-page bound). They are distinct from `ctx.resources`, the map made in fixture setup. Calls through the suite's fetch wrapper are timed and recorded; known credential headers are masked and bodies bounded. Do not put credentials in URLs or assume bodies are anonymized.

## 3. Data

- **Import:** `import(files: string[]): Promise<ImportResult>` returns `{ count, ids? }` (the default returns just `count`). The default reads nonblank NDJSON lines with `resourceType` and FHIR `id`, keeping the ids via PUT transactions of up to 500. It checks the response bundle shape, entry count and **every entry status** before invoking `onImportWrite(type,id)` for that committed chunk. Overrides should expand the same [file, URL and git inputs](testsuite.md#fixtures-and-cleanup) and report each confirmed write, even updates: later chunks can fail.
- **Truncate:** `truncate(types?: string[])` removes *all* resources of those types. Omit the list to use the resources in the first `rest` block of metadata. Default: repeatedly search ids and DELETE, then try `$expunge` per type (its HTTP status is not required to succeed). Fast paths are adapter-specific. [HAPI](../servers/hapi/server.ts) uses `$expunge` for a full managed reset; [Aidbox](../servers/aidbox/server.ts) can truncate selected tables and history.
- **Cleanup:** native suites normally call `cleanupResource(type,id)` on tracked writes, not full `truncate`. A write is tracked only from a `201` with a `Location` header (or a transaction entry's `response.location`): a server that answers `201` without `Location` — even with `body.id` — leaves those resources behind after a passing run. Return `Location`, or truncate the types in your fixture. Default is DELETE; 404 and 410 already mean gone. Overwriting an imported id then cleaning it **deletes** it. This is not a snapshot/restore facility. Use disposable data even when attaching by URL.

## Walkthrough: add a managed or attachable server

The [Candle adapter](../servers/candle/server.ts) is a working small example. To add a second configuration of that implementation:

1. Create `servers/candle-local/server.ts`. `ComposeServer` supplies `fetch`, FHIR headers and `stop` (Compose `down -v` only for a project it started):

   ```ts
   import { ComposeServer, type StartOpts } from "fhirtone";

   export default class CandleLocal extends ComposeServer {
     title = "Candle local R4";
     base = process.env.CANDLE_LOCAL_URL ?? "";
     async start(opts: StartOpts) {
       if (this.base) return; // attach
       await this.up(opts, `http://localhost:${opts.port}/fhir/r4`, {
         FHIRTONE_CANDLE_LOCAL_PORT: String(opts.port),
       });
     }
   }
   ```

2. Add `servers/candle-local/docker-compose.yaml`. The adapter passes the allocated port to Compose; avoid fixed container names and host ports. Pin an image version/digest for reproducible comparisons.

   ```yaml
   services:
     candle:
       image: ghcr.io/fhir/fhir-candle:latest
       command: ["--r4", "r4"]
       ports: ["127.0.0.1:${FHIRTONE_CANDLE_LOCAL_PORT}:5826"]
   ```

3. Add a README with the FHIR base, optional env vars, image/version, auth and any fixture limitations. No central registration is needed for a directory under the configured repo source. For another repo, put the adapter in `fhirtone/servers/<id>/` and add its source or [registry entry](../registry/README.md).
4. Verify discovery, metadata and one real interaction in both modes. The separate `caps` command may start/stop its own managed instance.

   ```sh
   fhirtone ls
   fhirtone caps --against candle-local
   fhirtone run smoke#hello --server candle-local
   CANDLE_LOCAL_URL=http://localhost:18100/fhir/r4 fhirtone run smoke#hello --server candle-local
   bun test src && bun run typecheck
   ```

### Check a managed adapter offline

Run the ready-made `fhir-r4#crud/read` against your adapter and confirm the whole path: `start` on the
allocated port → `metadata` → fixture `POST Patient` → `GET Patient/<id>` → `DELETE` of the fixture → `stop`, **also
when the test fails**. [`examples/managed-mock`](../examples/managed-mock/servers/mock/server.ts) is a synthetic
managed adapter (an in-process `Bun.serve`, no Docker, no network) that counts its writes; `MOCK_MODE` picks the
outcome. From any empty folder — set `FT` to your checkout; nothing is copied, the config points at it:

```sh
FT=$HOME/fhirtone                     # your fhirtone checkout
mkdir mock-check && cd mock-check
echo "export default { sources: [\"$FT\", \"$FT/examples/managed-mock\"] };" > fhirtone.config.ts
for m in ok fail500 noread; do MOCK_MODE=$m bun "$FT/src/cli.ts" run 'fhir-r4#crud/read' --server mock; done
bun "$FT/src/cli.ts" results                  # the last run (noread): 1 unsupported
```

To test your own adapter instead, put it in `servers/<id>/server.ts` of this folder and add `"."` to `sources`.

| `MOCK_MODE` | Status | Cleanup line | Adapter on `stop` |
|---|---|---|---|
| `ok` | pass, exit 0 | `cleanup: deleted 1 of 1` | `created=1 deleted=1 left=0` |
| `fail500` (read advertised, `GET` → 500) | fail, exit 1 | `cleanup: deleted 1 of 1` | `created=1 deleted=1 left=0` |
| `noread` (no `read` in metadata) | unsupported, exit 0 | — | `created=0 deleted=0` |

After each run the port printed by `stop` is closed (`lsof -nP -iTCP:<port> -sTCP:LISTEN` is empty). For your own
adapter, run the same `fhir-r4#crud` against it and compare the server's own create/delete counts (or a search
before and after) with the cleanup lines; `FHIRTONE_KEEP=1` deliberately skips both cleanup and `stop`.

### Authentication belongs in the adapter

- [Aidbox](../servers/aidbox/README.md) uses `AIDBOX_URL` to attach; managed startup needs `AIDBOX_LICENSE`. Its fetch builds a `Request` and adds Basic auth from `AIDBOX_CLIENT_ID` / `AIDBOX_CLIENT_SECRET` **only** for the base origin and only without a caller `Authorization` header.
- [Medplum](../servers/medplum/server.ts) skips Compose when `MEDPLUM_URL` is set, but still logs in in `start`: `/auth/login` with `MEDPLUM_EMAIL` / `MEDPLUM_PASSWORD`, then `/oauth2/token` with the authorization code and verifier. `fetch` supplies that bearer token under the same origin/header checks. Do not forward credentials just because an absolute pagination URL was returned.
- See [MS FHIR](../servers/msfhir/README.md) for a database sidecar and [sof-js](../servers/sof-js/server.ts) for custom readiness. Avoid baking vendor login steps into portable tests.

## Class servers and legacy compatibility

All shipped adapters use classes. Older external `defineServer` objects use the legacy client/lifecycle; the native bridge maps an optional `admin.reset` to `truncate` (it cannot target types). Do not add a class `reset`, a universal `settle` delay, or a features table duplicating `/metadata`: use explicit `truncate`, `ctx.eventually` and capability gates. These keep tests from depending on one server's internal test API.
