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

/** Conformance level of a rule, as the spec words it (RFC 2119). */
export type Level = "SHALL" | "SHOULD" | "MAY";
/** A quote: its text, or { spec, text } with the place it comes from — a spec page or anchor (relative to the suite's
 *  canonical) or any full URL, e.g. a chat.fhir.org message where the rule was discussed. */
export type Quote = string | { spec?: string; text: string; author?: string };
/** A quote as reports carry it: always an object; `spec` as written in the test (resolve it with specUrl). */
export interface SpecQuote { text: string; spec?: string; author?: string }
/** quote → a list of { text, spec? }: one string, one object or a list of both. */
export const quotesOf = (q: Quote | Quote[] | undefined): SpecQuote[] =>
  (q === undefined ? [] : Array.isArray(q) ? q : [q]).map(x => typeof x === "string" ? { text: x } : { text: x.text, ...(x.spec ? { spec: x.spec } : {}), ...(x.author ? { author: x.author } : {}) });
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

/** ctx.test — the running test as it is declared, read-only. Only tests have it; fixture setup does not. */
export interface TestInfo<TD = Fields> {
  /** Id in the suite, as in reports: "crud/read", "engine/basic.basic-attribute". */
  readonly id: string;
  readonly title: string;
  readonly spec?: string;
  readonly quote: readonly SpecQuote[];
  readonly level?: Level;
  readonly features: readonly string[];
  readonly tags: readonly string[];
  readonly fixtures: readonly string[];
  readonly readOnly: boolean;
  readonly after: readonly string[];
  readonly timeoutMs?: number;
  /** The test's own `data` (without the suite's): its inputs and expected values. */
  readonly data: TD;
}

export interface TestDef<F = Fields, D = Fields, Id extends string = string> {
  title: string;
  /** Capabilities the server must declare (checked against /metadata before the run):
   *  "interaction:Patient.create", "interaction:transaction", "search:Patient.family", "op:$validate". */
  features?: string[];
  /** The requirement in the spec this test checks, e.g. "http.html#create". */
  spec?: string;
  /** The words of the spec this test checks, quoted as written there (a sentence or two each). One quote, or several
   *  when the rule is spread over places: { spec, text } gives a quote its own link (else the test's `spec`). A quote may
   *  also come from a discussion of the rule: { spec: "https://chat.fhir.org/#narrow/...", text } — the web page
   *  lists all quotes, each with its source.
   *  Shown under the spec link on the web page and by `plan`. */
  quote?: Quote | Quote[];
  /** How strong the rule is in the spec: SHALL (must), SHOULD (recommended), MAY (optional). Shown next to the test;
   *  a failed SHOULD is still a fail, but reports can tell it from a failed SHALL. */
  level?: Level;
  tags?: string[];
  /** Keys of fixtures this test needs; they are set up first (once per server) and come in ctx.fixtures.<key>.
   *  A fixture that failed → this test is "error"; unsupported → "unsupported". Tests never pass data to each other. */
  fixtures?: (keyof F & string)[];
  /** true = the test only reads (GET/HEAD, POST _search): no side effects on the server.
   *  The runner checks it — a write in such a test is a fail — and may run read-only tests in parallel
   *  and on shared servers. Fixtures may still write. Default: not declared. */
  readOnly?: boolean;
  /** Inputs and expected values of this test, plain JSON (no functions, RegExp, Date): ctx.test.data, and ctx.data
   *  merged over the suite's `data`. The web page shows each key as a labelled block. Not loaded into the server. */
  data?: Record<string, unknown>;
  /** Ids of tests that must run first, whatever their result (order only, nothing is passed). */
  after?: Id[];
  /** Default 30 s. */
  timeoutMs?: number;
  test(ctx: TestCtx<F, D> & { test: TestInfo }): unknown;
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
  /** A case: what its spec page says the case covers, quoted as written there; one or several. Shown under the case row on the results page. */
  quote?: Quote | Quote[];
  /** Data loaded INTO the server before the tests that need them (create / truncate / setup). */
  fixtures?: { [K in keyof F]: FixtureDef };
  /** Plain data shared by all tests (ctx.data): inputs, expected values, tables. Never sent to the server. */
  data?: D;
  /** Default true: everything the suite created (201 + Location, transaction entries) is deleted at the end. */
  cleanup?: boolean;
  config?: SuiteConfig;
  /** One flat level: id → test. Order = order of keys. */
  tests: Record<Id, TestDef<F, D, Id>>;
  /** The suite's helpers, set by suite.defineCase (defineFns): ctx.fns in tests and fixtures, ctx bound, each call a step. */
  fns?: Record<string, SuiteFn>;
  /** Plain functions of defineFns: on ctx.fns as they are, no steps. */
  plain?: Record<string, (...args: never[]) => unknown>;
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
type Own<T> = unknown extends T ? {} : T;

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
type NativeFixtures<R, S, Deps, D, Shape, X = {}> = { [K in keyof Shape]: Shape[K] } & {
  [K in keyof R]: Omit<FixtureDef, "resources" | "fixtures" | "setup"> & {
    resources?: R[K] & Resources;
    fixtures?: (keyof R & string)[];
    setup?(ctx: TestCtx<SetupDependencies<Shape, At<Deps, K>>, D> & { resources: Created<R[K]> } & X): unknown;
  }
} & { [K in keyof S]: { setup?: S[K] } } & { [K in keyof Deps]: { fixtures?: Deps[K][] } };

type NativeTests<R, S, TD, Deps, D, X = {}> = {
  [K in keyof TD]: Omit<TestDef, "fixtures" | "after" | "data" | "test"> & {
    data?: TD[K] & Fields;
    fixtures?: (keyof R & string)[];
    after?: NoInfer<keyof TD & string>[];
    test(ctx: TestCtx<Selected<R, S, At<Deps, K>>, Merged<D, TD[K]>> & { test: TestInfo<Own<TD[K]>> } & X): unknown;
  }
} & { [K in keyof Deps]: { fixtures?: Deps[K][] } };

/** A shared helper of a suite: takes the test's ctx first. */
export type SuiteFn = (ctx: TestCtx, ...args: never[]) => unknown;
/** ctx.fns: the suite's helpers with ctx bound — ctx.fns.run(q) calls run(ctx, q). */
export type BoundFns<H> = { readonly [K in keyof H]: H[K] extends (ctx: TestCtx, ...args: infer A) => infer V ? (...args: A) => V : never };

/** ctx.fns as a case sees it: helpers with ctx bound, plain functions as they are. */
export type CtxFns<H, P> = BoundFns<H> & { readonly [K in keyof P]: P[K] };

/** What defineFns returns: the helpers as written, and defineCase for cases whose tests get them as ctx.fns. */
export interface Suite<H, P = {}> {
  fns: H;
  plain: P;
  defineCase<R, S, FD, TD, Deps, Shape, D extends Fields = {}>(def: Omit<TestSuite, "fixtures" | "data" | "tests" | "fns" | "plain"> & {
    data?: D; fixtures?: NativeFixtures<R, S, FD, D, Shape, { fns: CtxFns<H, P> }>; tests: NativeTests<R, S, TD, Deps, D, { fns: CtxFns<H, P> }>;
  }): typeof def & { fns: H; plain: P };
}

/** The shared helpers of a suite, kept in its suite.ts:
 *    export const suite = defineFns({ run, runPost }, { ids, json });
 *    // cases/run.ts
 *    export default suite.defineCase({ tests: { a: { title, test: async ctx => { const r = await ctx.fns.run({ _format: "json" }); ctx.fns.ids(ctx.fns.json(r.text)); } } } });
 *  `fns` take the test's ctx first (it is bound: ctx.fns.run(q) calls run(ctx, q)); the runner records each call
 *  as a step of the test (name, arguments, result, time) and files the HTTP calls made inside it under that step.
 *  `plain` are ordinary functions (parsers, builders) put on ctx.fns as they are, without steps. */
export function defineFns<H extends Record<string, SuiteFn>, P extends Record<string, (...args: never[]) => unknown> = {}>(fns: H, plain?: P): Suite<H, P> {
  const pl = (plain ?? {}) as P;
  return { fns, plain: pl, defineCase: def => Object.assign(def, { fns, plain: pl }) };
}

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

/** Thrown (or via ctx.unsupported) → "unsupported". */
export class Unsupported extends Error { name = "Unsupported"; }
/** Thrown (or via ctx.ok) → "error": the setup broke, not the checked behaviour. */
export class SetupError extends Error { name = "SetupError"; }
