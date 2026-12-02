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
import type { LegacyServer, ServerDef, ServerEnv, SuiteDef } from "./types";
import type { FHIRServer } from "./server";
export { FHIRServer, FHIRError, resolve } from "./server";
export { ComposeServer } from "./compose-server";
export type { FHIRResponse, StartOpts, ImportResult, SearchParams, RequestOpts } from "./server";
export type * from "./types";
export { Unsupported, SetupError, cases } from "./suite";
export type { TestSuite, TestDef, FixtureDef, TestCtx } from "./suite";
export type { Gen } from "./gen";
export { match } from "./match";
export { is } from "./is";

export interface FhirtoneGlobal {
  server: FHIRServer | LegacyServer | null;
  plan: boolean;
  /** needs recorded per (file, title) — written to a sidecar file for the reporter */
  notes: { file: string; title: string; kind: "test" | "describe"; needs: string[]; reason?: string }[];
  unmet(need: string): string | null;
}
export const g = (): FhirtoneGlobal => {
  const x = (globalThis as any).__fhirtone as FhirtoneGlobal | undefined;
  if (!x) throw new Error("fhirtone: no server injected — run tests with `fhirtone run` (or bun test --preload fhirtone/preload)");
  return x;
};

/** The server under test. A FHIRServer subclass instance; legacy defineServer() servers expose the old call* API. */
export const server: FHIRServer & Omit<LegacyServer, keyof FHIRServer> = new Proxy({} as any, {
  get(_t, k) {
    const s = g().server;
    if (!s) throw new Error(`fhirtone: server.${String(k)} used while only planning`);
    return (s as any)[k];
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
  const wrap = <F extends (...a: any[]) => any>(real: F, skip: F, kind: "test" | "describe"): F =>
    ((title: string, ...rest: any[]) => {
      st.notes.push({ file, title, kind, needs, reason });
      return (reason ? skip : real)(title, ...rest);
    }) as unknown as F;
  const t = wrap(bunTest as any, bunTest.skip as any, "test") as TestLike;
  return { test: t, it: t, describe: wrap(bunDescribe as any, bunDescribe.skip as any, "describe") as DescribeLike };
}

export function defineServer(def: ServerDef | ((env: ServerEnv) => ServerDef)) { return def; }
export function defineSuite<T extends SuiteDef>(def: T) { return def; }
