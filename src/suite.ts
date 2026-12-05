// Native fhirtone suites: a suite is a plain object, a test is an object with metadata and a function.
// Everything a test needs comes in one parameter — the server, expect, helpers and the fixtures it asked for.
// No globals, no preload, no Proxy: the runner calls test({ server, … }) for each server in one process.
//
//   export default defineSuite({
//     title: "FHIR R4 CRUD",
//     tests: {
//       create: { title: "create returns 201", features: ["interaction:Patient.create"],
//                 test: async (ctx) => { const r = await ctx.server.create(p); ctx.expect(r.status).toBe(201); return r.body; } },
//       read:   { title: "read returns 200", fixtures: ["patient"],
//                 test: async (ctx) => { ctx.expect((await ctx.server.read("Patient", ctx.fixtures.patient.pt.id)).status).toBe(200); } },
//     },
//   });
import type { expect as bunExpect } from "bun:test";
import type { FHIRResponse, FHIRServer } from "./server";
import type { Resource, Stored, SuiteDef } from "./types";
import type { Gen } from "./gen";
import type { Is } from "./is";
import type { Receiver, ReceiverOpts } from "./receiver";

type Fields = Record<string, unknown>;
type Resources = Record<string, Resource>;

/** A recorded fetch may substitute parsed JSON for the Web Response's stream. */
type SuiteResponse = Omit<Response, "body" | "json"> & { body: unknown; json(): Promise<unknown> };
type SuiteServer = Omit<FHIRServer, "fetch"> & { fetch(input: RequestInfo | URL, init?: RequestInit): Promise<SuiteResponse> };

/** The one parameter of every test and fixture. */
export interface TestCtx<F = Fields, D = Fields> {
  /** The server under test. Its calls during this test are recorded for the report. */
  server: SuiteServer;
  expect: typeof bunExpect;
  /** 2xx → the parsed body; otherwise a SetupError (the test ends as "error", not "fail"). */
  ok<T>(r: FHIRResponse<T>): T;
  /** Matcho-style check (src/match.ts), fails the test listing every mismatch:
   *  ctx.match(r, { status: 201, headers: { location: "#Patient/" }, body: { meta: { versionId: "present?" } } }) */
  match(actual: unknown, pattern: unknown): void;
  /** Predicates for match: { name: ctx.is.String, birthDate: ctx.is.Date, subject: { reference: ctx.is.Reference.of("Patient") } } */
  is: Is;
  /** End the test as "unsupported" with this reason. */
  unsupported(why: string): never;
  /** Retry fn until it does not throw (default 10 s, every 500 ms); then rethrow the last error. */
  eventually<T>(fn: () => Promise<T>, o?: { timeoutMs?: number; everyMs?: number }): Promise<T>;
  /** A fresh HTTP endpoint for calls from the server under test (subscription notifications, …), open until the
   *  test or fixture ends. Give the server `url`; read what arrives with next() / wait(). Each incoming request
   *  is recorded as evidence. Reachable from Docker as host.docker.internal; FHIRTONE_RECEIVER_URL replaces it. */
  receiver(opts?: ReceiverOpts): Promise<Receiver>;
  /** Plain data for the test, never sent to the server: suite `data` merged with the test's own `data`. */
  data: D;
  /** Read a file of the suite folder: .ndjson → array, .json → value, anything else → text. */
  file(path: `${string}.ndjson`): Promise<unknown[]>;
  file(path: `${string}.${"txt" | "csv" | "sql" | "xml" | "md"}`): Promise<string>;
  file(path: string): Promise<unknown>;
  /** Test data generators: ctx.gen.patient({ id }) → a valid Patient; fields given override the defaults. */
  gen: Gen;
  /** A note in the report next to the HTTP calls. */
  log(msg: string, value?: unknown): void;
  /** Aborted when the test times out. */
  signal: AbortSignal;
  /** The fixtures listed in `fixtures`, by key: ctx.fixtures.patient.pt */
  fixtures: F;
}

export interface TestDef<F = Fields, D = Fields, Id extends string = string> {
  title: string;
  /** Capabilities the server must declare (checked against /metadata before the run):
   *  "interaction:Patient.create", "interaction:transaction", "search:Patient.family", "op:$validate". */
  features?: string[];
  /** The requirement in the spec this test checks, e.g. "http.html#create". */
  spec?: string;
  tags?: string[];
  /** Keys of fixtures this test needs; they are set up first (once per server) and come in ctx.fixtures.<key>.
   *  A fixture that failed → this test is "error"; unsupported → "unsupported". Tests never pass data to each other. */
  fixtures?: (keyof F & string)[];
  /** true = the test only reads (GET/HEAD, POST _search): no side effects on the server.
   *  The runner checks it — a write in such a test is a fail — and may run read-only tests in parallel
   *  and on shared servers. Fixtures may still write. Default: not declared. */
  readOnly?: boolean;
  /** Plain data for this test (ctx.data), merged over the suite's `data`. Not loaded into the server. */
  data?: Record<string, unknown>;
  /** Ids of tests that must run first, whatever their result (order only, nothing is passed). */
  after?: Id[];
  /** Default 30 s. */
  timeoutMs?: number;
  test(ctx: TestCtx<F, D>): unknown;
}

/** Setup shared by tests: runs once per server, on first use. Failure → the tests that need it are "error".
 *  Steps, in this order, each optional:
 *    truncate  — delete all resources of these types first
 *    resources — create these resources, in key order. A reference "@key" points to an earlier one and is
 *                replaced with "Type/<id the server gave>". Created resources come back by key: ctx.fixtures.<fixture>.<key>
 *    setup     — any code; it sees the created resources in ctx.resources. Its return value (if any) is the result. */
export interface FixtureDef {
  title?: string;
  features?: string[];
  /** Other fixtures this one builds on; in ctx.fixtures. */
  fixtures?: string[];
  truncate?: string[];
  /** NDJSON files of the suite folder (or globs, or http(s) URLs) loaded with server.import(): ids are kept.
   *  Runs after truncate, before resources. Written ids are tracked for cleanup. */
  import?: string[];
  resources?: Record<string, Resource>;
  setup?(ctx: TestCtx & { resources: Record<string, Resource> }): unknown | Promise<unknown>;
}


export interface TestSuite<F = Fields, D extends Fields = Fields, Id extends string = string> {
  title: string;
  /** Legacy suite.ts only: semantic version of the suite. A case takes it from the suite's package.json. */
  version?: string;
  /** A case: the page it covers, relative to fhirtone.spec.canonical ("http.html") or a full URL.
   *  Legacy suite.ts: { canonical, version }. */
  spec?: string | { canonical: string; version: string };
  /** Data loaded INTO the server before the tests that need them (create / truncate / setup). */
  fixtures?: { [K in keyof F]: FixtureDef };
  /** Plain data shared by all tests (ctx.data): inputs, expected values, tables. Never sent to the server. */
  data?: D;
  /** Default true: everything the suite created (201 + Location, transaction entries) is deleted at the end. */
  cleanup?: boolean;
  config?: SuiteConfig;
  /** One flat level: id → test. Order = order of keys. */
  tests: Record<Id, TestDef<F, D, Id>>;
}

export interface SuiteConfig {
  /** Default true: ctx.server.fetch parses a JSON answer and puts it on the Response as `body`:
   *  const r = await ctx.server.fetch("Patient/1"); ctx.match(r, { status: 200, body: { id: "1" } }).
   *  r.json()/r.text() still work. false = a plain Response (for tests of raw streams). */
  json?: boolean;
  /** POSTs that do not change the server, for the readOnly check: safe operations sent with a body,
   *  e.g. [/\/\$sql-run(\?|$)/]. POST …/_search is always safe. */
  safe?: RegExp[];
}

type At<M, K> = K extends keyof M ? M[K] : never;
type Created<R> = { [K in keyof R]: R[K] extends Resource ? Stored<R[K]> : never };
type ResultOrCreated<V, R> = V extends void ? Created<R> : V;
type FixtureValue<Setup, R> = Setup extends (...args: never[]) => infer V
  ? ResultOrCreated<Awaited<V>, R> : Created<R>;
type Selected<R, S, Keys> = { [K in Extract<Keys, keyof R>]: FixtureValue<At<S, K>, R[K]> };
type Merged<S, T> = Omit<S, keyof T> & (unknown extends T ? {} : T);

// Infer each column separately: TS can reverse-map resources and dependency lists before it
// contextualizes callbacks, then infer a setup's return before contextualizing tests. Do not
// constrain these map parameters to string index signatures (that would erase their literal keys).
type SetupDependencies<Shape, Keys> = {
  // Pure resource declarations and callbacks already typed outside the suite are known.
  // Context-sensitive sibling setups cannot safely infer their returns from each other.
  [K in Extract<Keys, keyof Shape>]: unknown extends Shape[K] ? unknown
    : Shape[K] extends { setup: (...args: never[]) => infer V } ? ResultOrCreated<Awaited<V>, At<Shape[K], "resources">>
    : Created<At<Shape[K], "resources">>;
};
type NativeFixtures<R, S, Deps, D, Shape> = { [K in keyof Shape]: Shape[K] } & {
  [K in keyof R]: Omit<FixtureDef, "resources" | "fixtures" | "setup"> & {
    resources?: R[K] & Resources;
    fixtures?: (keyof R & string)[];
    setup?(ctx: TestCtx<SetupDependencies<Shape, At<Deps, K>>, D> & { resources: Created<R[K]> }): unknown;
  }
} & { [K in keyof S]: { setup?: S[K] } } & { [K in keyof Deps]: { fixtures?: Deps[K][] } };

type NativeTests<R, S, TD, Deps, D> = {
  [K in keyof TD]: Omit<TestDef, "fixtures" | "after" | "data" | "test"> & {
    data?: TD[K] & Fields;
    fixtures?: (keyof R & string)[];
    after?: NoInfer<keyof TD & string>[];
    test(ctx: TestCtx<Selected<R, S, At<Deps, K>>, Merged<D, TD[K]>>): unknown;
  }
} & { [K in keyof Deps]: { fixtures?: Deps[K][] } };

/** Define a native suite with context inferred from its data, fixtures and test ids. */
export function defineSuite<R, S, FD, TD, Deps, Shape, D extends Fields = {}>(def: Omit<TestSuite, "fixtures" | "data" | "tests"> & {
  data?: D; fixtures?: NativeFixtures<R, S, FD, D, Shape>; tests: NativeTests<R, S, TD, Deps, D>;
}): typeof def;
/** Define metadata for a suite implemented with bun:test (test file paths instead of a test map). */
export function defineSuite<T extends SuiteDef>(def: T): T;
export function defineSuite(def: unknown) { return def; }
/** Define one case of a suite package: cases/<id>.ts (docs/suite-package.md). Same fields as a native suite;
 *  version, description and spec of the whole suite live in its package.json. */
export { defineSuite as defineCase };

type CaseData<R, D> = Omit<D, "row"> & { row: R };
type CaseDef<F extends string, R, A extends string, D> = TestDef<Record<F, unknown>, CaseData<R, D>, A> & { data: CaseData<R, D> };

/** A table of rows → flat tests "<prefix>.<row.id>" (docs/design.md §17). Ids come from the row, not its index,
 *  so they stay stable when rows are added. Fields may be values or functions of the row.
 *
 *    tests: { ...cases("date", rows, { title: r => `Patient?${r.q}`, test: r => async ctx => { … } }) } */
export function cases<const Prefix extends string, const R extends { id: string }, F extends string = never, A extends string = never, D extends Fields = {}>(
  prefix: Prefix,
  rows: readonly R[],
  t: { [K in keyof Omit<TestDef, "test" | "fixtures" | "after" | "data">]?: TestDef[K] | ((row: R) => TestDef[K]) } & {
    title: string | ((row: R) => string);
    fixtures?: F[] | ((row: R) => F[]);
    after?: A[] | ((row: R) => A[]);
    data?: D | ((row: R) => D);
    test: (row: R) => TestDef<Record<F, unknown>, CaseData<R, D>>["test"];
  },
): Record<`${Prefix}.${R["id"]}`, CaseDef<F, R, A, D>> {
  const out: Record<string, CaseDef<F, R, A, D>> = {};
  for (const row of rows) {
    const id = `${prefix}.${row.id}`;
    if (!row.id || out[id]) throw new Error(`cases("${prefix}"): ${row.id ? `duplicate id "${row.id}"` : "a row without id"}`);
    const def: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(t)) def[k] = k === "test" ? (v as (r: R) => unknown)(row) : typeof v === "function" ? (v as (r: R) => unknown)(row) : v;
    def.data = { ...(def.data as object ?? {}), row };
    out[id] = def as unknown as CaseDef<F, R, A, D>;
  }
  return out;
}

/** Thrown (or via ctx.unsupported) → "unsupported". */
export class Unsupported extends Error { name = "Unsupported"; }
/** Thrown (or via ctx.ok) → "error": the setup broke, not the checked behaviour. */
export class SetupError extends Error { name = "SetupError"; }
