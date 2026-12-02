// Native fhirtone suites: a suite is a plain object, a test is an object with metadata and a function.
// Everything a test needs comes in one parameter — the server, expect, helpers and the results of its deps.
// No globals, no preload, no Proxy: the runner calls test({ server, … }) for each server in one process.
//
//   export default {
//     title: "FHIR R4 CRUD",
//     tests: {
//       create: { title: "create returns 201", features: ["interaction:Patient.create"],
//                 test: async (ctx) => { const r = await ctx.server.create(p); ctx.expect(r.status).toBe(201); return r.body; } },
//       read:   { title: "read returns 200", deps: ["create"],
//                 test: async (ctx) => { ctx.expect((await ctx.server.read("Patient", ctx.deps.create.id)).status).toBe(200); } },
//     },
//   } satisfies TestSuite;
import type { expect as bunExpect } from "bun:test";
import type { FHIRResponse, FHIRServer } from "./server";
import type { Resource } from "./types";
import type { Gen } from "./gen";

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
  /** End the test as "unsupported" with this reason. */
  unsupported(why: string): never;
  /** Retry fn until it does not throw (default 10 s, every 500 ms); then rethrow the last error. */
  eventually<T>(fn: () => Promise<T>, o?: { timeoutMs?: number; everyMs?: number }): Promise<T>;
  /** Read an NDJSON file of the suite folder (e.g. "data/patients.ndjson"). */
  data(file: string): Promise<Resource[]>;
  /** Test data generators: ctx.gen.patient({ id }) → a valid Patient; fields given override the defaults. */
  gen: Gen;
  /** A note in the report next to the HTTP calls. */
  log(msg: string, value?: unknown): void;
  /** Aborted when the test times out. */
  signal: AbortSignal;
  /** What the tests and fixtures listed in `deps` returned, by their id: ctx.deps.create */
  deps: Record<string, any>;
}

export interface TestDef {
  title: string;
  /** Capabilities the server must declare (checked against /metadata before the run):
   *  "interaction:Patient.create", "interaction:transaction", "search:Patient.family", "op:$validate". */
  features?: string[];
  /** The requirement in the spec this test checks, e.g. "http.html#create". */
  spec?: string;
  tags?: string[];
  /** Ids of tests or fixtures that must run first; what they returned is in ctx.deps.<id>.
   *  A dep that did not pass → this test is "skip" with the reason. */
  deps?: string[];
  /** Ids of tests that must run first, whatever their result (order only, nothing passed in). */
  after?: string[];
  /** Default 30 s. */
  timeoutMs?: number;
  test(ctx: TestCtx): unknown | Promise<unknown>;
}

/** Setup shared by tests: runs once per server, on first use. Failure → the tests that need it are "error".
 *  Steps, in this order, each optional:
 *    truncate  — delete all resources of these types first
 *    resources — create these resources, in key order. A reference "@key" points to an earlier one and is
 *                replaced with "Type/<id the server gave>". Created resources come back by key: ctx.deps.<fixture>.<key>
 *    setup     — any code; it sees the created resources in ctx.resources. Its return value (if any) is the result. */
export interface FixtureDef {
  title?: string;
  features?: string[];
  deps?: string[];
  truncate?: string[];
  resources?: Record<string, Resource>;
  setup?(ctx: TestCtx & { resources: Record<string, Resource> }): unknown | Promise<unknown>;
}


export interface TestSuite {
  title: string;
  spec?: { canonical: string; version: string };
  fixtures?: Record<string, FixtureDef>;
  /** One flat level: id → test. Order = order of keys. */
  tests: Record<string, TestDef>;
}

/** Thrown (or via ctx.unsupported) → "unsupported". */
export class Unsupported extends Error { name = "Unsupported"; }
/** Thrown (or via ctx.ok) → "error": the setup broke, not the checked behaviour. */
export class SetupError extends Error { name = "SetupError"; }
