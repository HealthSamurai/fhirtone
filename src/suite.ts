// Native fhirtone suites: a suite is a plain object, a test is an object with metadata and a function.
// Everything a test needs comes in one parameter — the server, expect, helpers and the fixtures it asked for.
// No globals, no preload, no Proxy: the runner calls test({ server, … }) for each server in one process.
//
//   export default {
//     title: "FHIR R4 CRUD",
//     tests: {
//       create: { title: "create returns 201", features: ["interaction:Patient.create"],
//                 test: async (ctx) => { const r = await ctx.server.create(p); ctx.expect(r.status).toBe(201); return r.body; } },
//       read:   { title: "read returns 200", fixtures: ["patient"],
//                 test: async (ctx) => { ctx.expect((await ctx.server.read("Patient", ctx.fixtures.patient.pt.id)).status).toBe(200); } },
//     },
//   } satisfies TestSuite;
import type { expect as bunExpect } from "bun:test";
import type { FHIRResponse, FHIRServer } from "./server";
import type { Resource } from "./types";
import type { Gen } from "./gen";
import type { Is } from "./is";

/** The one parameter of every test and fixture. */
export interface TestCtx {
  /** The server under test. Its calls during this test are recorded for the report. */
  server: FHIRServer;
  expect: typeof bunExpect;
  /** 2xx → the parsed body; otherwise a SetupError (the test ends as "error", not "fail"). */
  ok<T = any>(r: FHIRResponse): T;
  /** Matcho-style check (src/match.ts), fails the test listing every mismatch:
   *  ctx.match(r, { status: 201, headers: { location: "#Patient/" }, body: { meta: { versionId: "present?" } } }) */
  match(actual: unknown, pattern: unknown): void;
  /** Predicates for match: { name: ctx.is.String, birthDate: ctx.is.Date, subject: { reference: ctx.is.Reference.of("Patient") } } */
  is: Is;
  /** End the test as "unsupported" with this reason. */
  unsupported(why: string): never;
  /** Retry fn until it does not throw (default 10 s, every 500 ms); then rethrow the last error. */
  eventually<T>(fn: () => Promise<T>, o?: { timeoutMs?: number; everyMs?: number }): Promise<T>;
  /** Plain data for the test, never sent to the server: suite `data` merged with the test's own `data`. */
  data: Record<string, any>;
  /** Read a file of the suite folder: .ndjson → array, .json → value, anything else → text. */
  file(path: string): Promise<any>;
  /** Test data generators: ctx.gen.patient({ id }) → a valid Patient; fields given override the defaults. */
  gen: Gen;
  /** A note in the report next to the HTTP calls. */
  log(msg: string, value?: unknown): void;
  /** Aborted when the test times out. */
  signal: AbortSignal;
  /** The fixtures listed in `fixtures`, by key: ctx.fixtures.patient.pt */
  fixtures: Record<string, any>;
}

export interface TestDef {
  title: string;
  /** Capabilities the server must declare (checked against /metadata before the run):
   *  "interaction:Patient.create", "interaction:transaction", "search:Patient.family", "op:$validate". */
  features?: string[];
  /** The requirement in the spec this test checks, e.g. "http.html#create". */
  spec?: string;
  tags?: string[];
  /** Keys of fixtures this test needs; they are set up first (once per server) and come in ctx.fixtures.<key>.
   *  A fixture that failed → this test is "error"; unsupported → "unsupported". Tests never pass data to each other. */
  fixtures?: string[];
  /** true = the test only reads (GET/HEAD, POST _search): no side effects on the server.
   *  The runner checks it — a write in such a test is a fail — and may run read-only tests in parallel
   *  and on shared servers. Fixtures may still write. Default: not declared. */
  readOnly?: boolean;
  /** Plain data for this test (ctx.data), merged over the suite's `data`. Not loaded into the server. */
  data?: Record<string, unknown>;
  /** Ids of tests that must run first, whatever their result (order only, nothing is passed). */
  after?: string[];
  /** Default 30 s. */
  timeoutMs?: number;
  test(ctx: TestCtx): unknown | Promise<unknown>;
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
   *  Runs after truncate, before resources. Not tracked for cleanup. The value in ctx.resources: { imported: n }. */
  import?: string[];
  resources?: Record<string, Resource>;
  setup?(ctx: TestCtx & { resources: Record<string, Resource> }): unknown | Promise<unknown>;
}


export interface TestSuite {
  title: string;
  spec?: { canonical: string; version: string };
  /** Data loaded INTO the server before the tests that need them (create / truncate / setup). */
  fixtures?: Record<string, FixtureDef>;
  /** Plain data shared by all tests (ctx.data): inputs, expected values, tables. Never sent to the server. */
  data?: Record<string, unknown>;
  /** Default true: everything the suite created (201 + Location, transaction entries) is deleted at the end. */
  cleanup?: boolean;
  config?: SuiteConfig;
  /** One flat level: id → test. Order = order of keys. */
  tests: Record<string, TestDef>;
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

/** A table of rows → flat tests "<prefix>.<row.id>" (docs/design.md §17). Ids come from the row, not its index,
 *  so they stay stable when rows are added. Fields may be values or functions of the row.
 *
 *    tests: { ...cases("date", rows, { title: r => `Patient?${r.q}`, test: r => async ctx => { … } }) } */
export function cases<R extends { id: string }>(
  prefix: string,
  rows: R[],
  t: { [K in keyof Omit<TestDef, "test">]?: TestDef[K] | ((row: R) => TestDef[K]) } & { title: string | ((row: R) => string); test: (row: R) => TestDef["test"] },
): Record<string, TestDef> {
  const out: Record<string, TestDef> = {};
  for (const row of rows) {
    const id = `${prefix}.${row.id}`;
    if (!row.id || out[id]) throw new Error(`cases("${prefix}"): ${row.id ? `duplicate id "${row.id}"` : "a row without id"}`);
    const def: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(t)) def[k] = k === "test" ? (v as (r: R) => unknown)(row) : typeof v === "function" ? (v as (r: R) => unknown)(row) : v;
    def.data = { ...(def.data as object ?? {}), row };
    out[id] = def as unknown as TestDef;
  }
  return out;
}

/** Thrown (or via ctx.unsupported) → "unsupported". */
export class Unsupported extends Error { name = "Unsupported"; }
/** Thrown (or via ctx.ok) → "error": the setup broke, not the checked behaviour. */
export class SetupError extends Error { name = "SetupError"; }
