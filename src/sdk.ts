// The "fhirtone" package as seen by suite authors. Tests are ordinary bun:test files:
//
//   import { describe, test, expect, beforeAll } from "bun:test";
//   import { server, requires } from "fhirtone";
//
//   requires("interaction:Patient.create").describe("create", () => {
//     test("[http-create] returns 201", async () => {
//       expect((await server.callPOST("/Patient", {...})).status).toBe(201);
//     });
//   });
//
// `server` is the server under test, injected by the fhirtone preload. `requires()` skips a test or a
// describe when the server lacks a capability and records why, so the report says "unsupported: …".
import { describe as bunDescribe, test as bunTest } from "bun:test";
import type { LegacyServer, ServerDef, ServerEnv } from "./types";
import type { FHIRServer } from "./server";
export { FHIRServer, FHIRError, resolve } from "./server";
export { ComposeServer } from "./compose-server";
export type { Bundle, FHIRResponse, StartOpts, ImportResult, SearchParams, RequestOpts } from "./server";
export type * from "./types";
export { Unsupported, SetupError, defineSuite, defineCase, defineFns } from "./suite";
export type { TestSuite, TestDef, FixtureDef, TestCtx, TestInfo, Suite as SuiteHelpers, SuiteFn, BoundFns, CtxFns, Quote, SpecQuote, Level } from "./suite";
export type { Gen } from "./gen";
export type { Receiver, ReceiverOpts, Incoming } from "./receiver";
export { match } from "./match";
export { rest, get, post, put, patch, answer, matchGet, matchPost, matchPut, matchPatch, matchDelete } from "./rest";
export type { Answer, Query } from "./rest";
export { is } from "./is";

export interface FhirtoneGlobal {
  server: FHIRServer | LegacyServer | null;
  plan: boolean;
  /** needs recorded per (file, title) — written to a sidecar file for the reporter */
  notes: { file: string; title: string; kind: "test" | "describe"; needs: string[]; reason?: string }[];
  unmet(need: string): string | null;
}
export const g = (): FhirtoneGlobal => {
  const x = (globalThis as typeof globalThis & { __fhirtone?: FhirtoneGlobal }).__fhirtone;
  if (!x) throw new Error("fhirtone: no server injected — run tests with `fhirtone run` (or bun test --preload fhirtone/preload)");
  return x;
};

/** The server under test. A FHIRServer subclass instance; legacy defineServer() servers expose the old call* API. */
type InjectedServer = FHIRServer & Omit<LegacyServer, keyof FHIRServer>;
export const server = new Proxy({} as InjectedServer, {
  get(_t, k) {
    const s = g().server;
    if (!s) throw new Error(`fhirtone: server.${String(k)} used while only planning`);
    return Reflect.get(s, k);
  },
});

function callerFile(): string {
  const line = new Error().stack?.split("\n").find(l => /\.test\.[jt]sx?/.test(l)) ?? "";
  return line.match(/\(?((?:\/|[A-Za-z]:)[^():]+\.test\.[jt]sx?)/)?.[1] ?? "";
}

type TestLike = typeof bunTest;
type DescribeLike = typeof bunDescribe;

/** Gate tests on server capabilities: "interaction:Patient.create", "search:Patient.family", "op:sql-run", "admin.load". */
export function requires(...needs: string[]): { test: TestLike; it: TestLike; describe: DescribeLike } {
  const st = g();
  const reasons = st.plan || !st.server ? [] : needs.map(n => st.unmet(n)).filter((x): x is string => !!x);
  const file = callerFile();
  const reason = reasons.length ? reasons.join("; ") : undefined;
  const wrap = <F extends (...args: never[]) => unknown>(real: F, skip: (...args: never[]) => unknown, kind: "test" | "describe"): F =>
    new Proxy(real, { apply(target, receiver: unknown, args: unknown[]) {
      st.notes.push({ file, title: String(args[0]), kind, needs, reason });
      return Reflect.apply(reason ? skip : target, receiver, args);
    } });
  const t = wrap(bunTest, bunTest.skip, "test");
  return { test: t, it: t, describe: wrap(bunDescribe, bunDescribe.skip, "describe") };
}

export function defineServer(def: ServerDef | ((env: ServerEnv) => ServerDef)) { return def; }
