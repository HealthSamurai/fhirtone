// Core abstractions of fhirtone: Suite, Server, Framework, and what a run produces.

export type Status = "pass" | "fail" | "skip" | "unsupported" | "error";

/** Where a suite or server came from, pinned. */
export interface SourceInfo {
  spec: string;          // as written in config: "../fhirtone-suite-crud" or "git+file:///…#main"
  dir: string;           // local directory after resolution
  sha?: string;          // git commit
  dirty?: boolean;       // uncommitted changes in a path source
  /** An installed npm suite package: "@fhirtone/smoke@1.0.0". Its dir is the package itself. */
  package?: string;
}

// ---------- Suite ----------

/** A suite as fhirtone sees it: package.json of fhirtone/suites/<id>/ (docs/suite-package.md),
 *  or the default export of a legacy single-file suite.ts. */
export interface SuiteDef {
  title?: string;
  version?: string;      // semantic version of the suite itself (package.json "version")
  description?: string;  // package.json "description"
  spec?: { canonical: string; version: string };
  /** Case ids in order (files cases/<id>.ts or cases/<id>.test.ts). Absent for a legacy suite.ts. */
  cases?: string[];
  /** Default test timeout for every case, ms. */
  timeoutMs?: number;
  framework?: string;    // "native" when suite.ts exports { tests: {…} } (src/suite.ts); otherwise "bun" (bun:test files)
  tests?: string[];      // paths passed to bun test, default ["."] (the suite folder)
}
export interface Suite extends SuiteDef {
  id: string;
  dir: string;
  framework: string;
  source: SourceInfo;
  /** Run only these test ids (from "suite#id,id"); an id also selects "<id>.*" (engine/basic → every engine/basic.* test)
   *  and "<id>/*" (every test of a case). */
  only?: string[];
}

// ---------- Server ----------

export interface Res {
  status: number;
  headers: Headers;
  body: string;
  json<T = unknown>(): T;
}
export interface CallOpts {
  headers?: Record<string, string>;
  query?: Record<string, string | string[]>;
}
/** fetch() with the same signature as the global one; a relative URL is resolved against the server base. */
export type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

/** Raw HTTP client bound to a base URL: no retries, no redirects. */
export interface Http {
  baseUrl: string;
  /** Full fetch: relative URLs resolve against baseUrl, the server's auth is added, the call is recorded. */
  fetch: FetchLike;
  call(method: string, path: string, body?: unknown, opts?: CallOpts): Promise<Res>;
  callGET(path: string, opts?: CallOpts): Promise<Res>;
  callPOST(path: string, body?: unknown, opts?: CallOpts): Promise<Res>;
  callPUT(path: string, body?: unknown, opts?: CallOpts): Promise<Res>;
  callDELETE(path: string, opts?: CallOpts): Promise<Res>;
}

export type ResourceMeta = { versionId?: string; lastUpdated?: string; [k: string]: unknown };
export type Resource = { resourceType: string; id?: string; meta?: ResourceMeta; [k: string]: unknown };
/** A persisted resource with a known logical id. Servers need not return metadata. */
export type Stored<R extends Resource = Resource> = R & Pick<Resource, "meta" | "resourceType"> & { id: string };

/** Things the FHIR spec does not standardise. Every method optional. */
export interface ServerAdmin {
  reset?(): Promise<void>;
  load?(resources: Resource[]): Promise<void>;
  installPackage?(pkg: { name: string; version: string }): Promise<void>;
}

/**
 * Extensions: server-side helpers that tests of a given area need and FHIR does not standardise
 * (load a ViewDefinition for SQL on FHIR, wait for a bulk export job, …). Empty in the core: an extension
 * package or a suite adds its contract with module augmentation —
 *
 *   declare module "fhirtone" { interface ServerExt { sof: { sql(q: string): Promise<unknown[]> } } }
 *
 * — a server implements it in server.ts under `ext: { sof: { … } }`, a test gates on requires("ext.sof")
 * and calls server.ext.sof.sql(…). Missing extension → the test is "unsupported", never "fail".
 */
export interface ServerExt {}

export interface ServerEnv {
  /** Directory of the server folder (for docker-compose files etc.). */
  dir: string;
  runId: string;
  log(msg: string): void;
  /** Raw client with the server's auth, made after start(). */
  http(): Http;
}

/** Contents of fhirtone/servers/<id>/server.ts (default export, or a function of env). */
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
  /** Implementations of extensions this server supports (see ServerExt). */
  ext?: Partial<ServerExt>;
}
export interface Server {
  id: string;
  dir: string;
  source: SourceInfo;
  def: ServerDef;
  /** Set when server.ts exports a FHIRServer subclass (new API); def then only carries the title. */
  inst?: import("./server").FHIRServer;
}

/** Capabilities read from CapabilityStatement. */
export interface Capabilities {
  software?: { name?: string; version?: string };
  fhirVersion?: string;
  interactions: Record<string, string[]>;   // "Patient" → ["read","create",…]
  searchParams: Record<string, string[]>;   // "Patient" → ["family","gender",…]
  operations: string[];
  /** The CapabilityStatement itself — features (src/caps.ts) read it directly. */
  cs?: unknown;
}

/** What a test sees as `server` for a legacy defineServer() server. */
export interface LegacyServer extends Http {
  id: string;
  fhirVersion: string;
  caps: Capabilities;
  admin: Required<ServerAdmin>;
  /** Extensions; gate with requires("ext.<name>"). Using a missing one throws. */
  ext: ServerExt;
}

// ---------- Framework ----------

export interface PlannedTest {
  id: string;            // native: "<case>/<test>"; bun: "<file> > describe > … > title"
  /** The case (file in cases/) the test belongs to. */
  case?: string;
  file: string;
  path: string[];        // describe titles
  title: string;
  anchors: string[];     // from "[exp-6]" in titles
  /** Full URL of the rule: the test's (or its case's) spec resolved against the suite's spec.canonical. */
  spec?: string;
  /** SHALL / SHOULD / MAY of the rule (TestDef.level). */
  level?: "SHALL" | "SHOULD" | "MAY";
  /** The spec's own words for the rule (TestDef.quote), each with the full URL of its place when it names one. */
  quote?: { text: string; spec?: string; author?: string }[];
  line?: number;
}
/** One cell of the matrix as the framework receives it. */
export interface Cell {
  suite: Suite;
  server: { id: string; dir: string; baseUrl: string; caps: Capabilities; fhirVersion: string; fields?: Record<string, unknown> };
  /** Progress line in the run log. */
  log?(msg: string): void;
  /** The server object itself — native suites call it in this process. */
  inst?: import("./server").FHIRServer;
  runId: string;
  workDir: string;       // scratch dir for this cell (junit, sidecar)
  /** live progress: called as each test finishes (from the framework's console output) */
  onTest?: (t: { status: string; name: string; ms?: number }) => void;
}
export interface Framework {
  id: string;
  plan(suite: Suite, workDir: string): Promise<PlannedTest[]>;
  run(cell: Cell): Promise<Result[]>;
}

// ---------- Run ----------

export interface Result {
  suite: string;
  server: string;
  test: string;
  status: Status;
  reason?: string;
  message?: string;
  anchors: string[];
  /** Full URL of the rule the test checks (see PlannedTest.spec). */
  spec?: string;
  ms: number;
  /** line of the test in its file (1-based) */
  line?: number;
  /** HTTP calls the test made, in order (bodies truncated) */
  exchanges?: Exchange[];
  /** Calls of the suite's helpers (ctx.fns.*) in order; an exchange made inside one points at it by `step`. */
  steps?: Step[];
}
/** One call of a suite helper, ctx.fns.<name>(...args): arguments and result as short JSON. */
export interface Step {
  name: string;
  args: string;
  result?: string;
  error?: string;
  ms: number;
}
/** One HTTP request/response pair made by a test. */
export interface Exchange {
  method: string;
  url: string;
  reqHeaders?: Record<string, string>;
  reqBody?: string;
  status?: number;
  resHeaders?: Record<string, string>;
  resBody?: string;
  ms: number;
  error?: string;
  /** Where the call came from when not the test itself, e.g. "fixture patient". */
  note?: string;
  /** Index in Result.steps of the ctx.fns call that made this request. */
  step?: number;
}
export interface RunInfo {
  runId: string;
  status?: "running" | "done" | "failed";
  /** what is happening right now, e.g. "hapi: fhir-search" */
  current?: string;
  error?: string;
  startedAt: string;
  finishedAt?: string;
  fhirtone: string;
  suites: { id: string; title?: string; version?: string; description?: string; framework: string; source: SourceInfo; spec?: SuiteDef["spec"]; tests: number; cases?: { id: string; title?: string; tests: number }[] }[];
  servers: { id: string; title?: string; source: SourceInfo; baseUrl?: string; software?: Capabilities["software"]; fhirVersion?: string; error?: string }[];
}
