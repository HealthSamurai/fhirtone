// Framework "native": suite.ts exports a TestSuite object (src/suite.ts). Runs in the runner's process:
// for each test, test(ctx) is called with the server instance — no bun test, no preload, no JUnit.
import { expect } from "bun:test";
import { readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { anchorsOf } from "../junit";
import { recordFetch } from "../http";
import { unmet } from "../caps";
import { makeGen } from "../gen";
import { match, explain } from "../match";

class MatchError extends Error { name = "MatchError"; }
import { SetupError, Unsupported, type FixtureDef, type TestCtx, type TestDef, type TestSuite } from "../suite";
import type { FHIRServer, FHIRResponse } from "../server";
import type { Cell, Exchange, Framework, PlannedTest, Result, Resource, Suite } from "../types";

interface Flat { id: string; features: string[]; def: TestDef }

/** Tests of a suite in file order (one flat level). */
function flatten(tests: TestSuite["tests"]): Flat[] {
  return Object.entries(tests).map(([id, t]) => {
    if (typeof t?.test !== "function") throw new Error(`tests.${id}: not a test (needs test(ctx))`);
    return { id, features: t.features ?? [], def: t };
  });
}

async function load(suite: Suite): Promise<{ def: TestSuite; file: string; text: string }> {
  const file = join(suite.dir, "suite.ts");
  return { def: (await import(file)).default as TestSuite, file, text: readFileSync(file, "utf8") };
}

/** Line of `id:` / `"id":` in the file — where the test is defined. */
function lineOf(text: string, id: string): number | undefined {
  const re = new RegExp(`^\\s*(?:"${id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"|${/^[A-Za-z_$][\w$]*$/.test(id) ? id : "\\0"})\\s*:`);
  const i = text.split("\n").findIndex(l => re.test(l));
  return i >= 0 ? i + 1 : undefined;
}

export const isNativeSuite = (def: unknown) => !!def && typeof (def as TestSuite).tests === "object" && !Array.isArray((def as TestSuite).tests);

export const nativeFramework: Framework = {
  id: "native",

  async plan(suite) {
    const { def, file, text } = await load(suite);
    const rel = relative(suite.dir, file);
    return flatten(def.tests).map(f => ({ id: f.id, file: rel, path: [], title: f.def.title, anchors: anchorsOf(f.def.title), line: lineOf(text, f.id) }));
  },

  async run(cell: Cell) {
    const server = cell.inst;
    if (!server) throw new Error("native suites need a server instance");
    const { def, text } = await load(cell.suite);
    const flat = flatten(def.tests);
    const byId = new Map(flat.map(f => [f.id, f]));
    const fixtures = def.fixtures ?? {};
    const caps = cell.server.caps;
    const done = new Map<string, { status: Result["status"]; value?: unknown; reason?: string }>();
    const results: Result[] = [];

    /** Features → why not met (unsupported), or a thrown error for an unknown feature (a mistake in the suite). */
    const missing = (features: string[]) => {
      const why = features.map(f => {
        const r = unmet(f, caps, {}, {}, server);
        if (r?.startsWith("unknown need")) throw new SetupError(`unknown feature "${f}" — use interaction:, search:, op:`);
        return r;
      }).filter(Boolean);
      return why.length ? why.join("; ") : null;
    };

    /** ctx for one test or fixture; its server records calls into `ex`. */
    const makeCtx = (ex: Exchange[], deps: Record<string, unknown>, signal: AbortSignal, notes: string[]): TestCtx => {
      const s = Object.create(server) as FHIRServer;
      s.fetch = recordFetch(server.fetch.bind(server), x => { if (ex.length < 200) ex.push(x); });
      return {
        server: s, expect, deps, signal, gen: makeGen(`${cell.runId}-${cell.server.id}`.replace(/[^A-Za-z0-9-]/g, "").slice(-24)),
        ok<T>(r: FHIRResponse): T {
          if (r.status >= 200 && r.status < 300) return r.body as T;
          throw new SetupError(`${r.response?.url ?? ""} → ${r.status}${r.text ? ": " + r.text.slice(0, 300) : ""}`);
        },
        match(actual: unknown, pattern: unknown) {
          const ms = match(actual, pattern);
          if (ms.length) throw new MatchError(`match: ${ms.length} mismatch${ms.length > 1 ? "es" : ""}\n${explain(ms)}`);
        },
        unsupported(why: string): never { throw new Unsupported(why); },
        async eventually<T>(fn: () => Promise<T>, o: { timeoutMs?: number; everyMs?: number } = {}): Promise<T> {
          const until = Date.now() + (o.timeoutMs ?? 10_000);
          for (;;) {
            try { return await fn(); }
            catch (e) { if (Date.now() > until || signal.aborted) throw e; await Bun.sleep(o.everyMs ?? 500); }
          }
        },
        async data(file: string): Promise<Resource[]> {
          return readFileSync(join(cell.suite.dir, file), "utf8").split("\n").filter(l => l.trim()).map(l => JSON.parse(l));
        },
        log(msg: string, value?: unknown) { notes.push(value === undefined ? msg : `${msg} ${JSON.stringify(value)}`); },
      };
    };

    /** Run a test or fixture once per server (memoized in `done`): deps first, then features, then the function. */
    const runOne = async (id: string, stack: string[] = []): Promise<{ status: Result["status"]; value?: unknown; reason?: string }> => {
      const have = done.get(id);
      if (have) return have;
      if (stack.includes(id)) throw new SetupError(`dependency cycle: ${[...stack, id].join(" → ")}`);
      const t = byId.get(id);
      const fx: FixtureDef | undefined = fixtures[id];
      if (!t && !fx) throw new SetupError(`unknown dependency "${id}"`);
      const t0 = performance.now();
      const ex: Exchange[] = [];
      const notes: string[] = [];
      let out: { status: Result["status"]; value?: unknown; reason?: string; message?: string };
      try {
        for (const a of t?.def.after ?? []) await runOne(a, [...stack, id]);
        const depIds = (t ? t.def.deps : fx!.deps) ?? [];
        const deps: Record<string, unknown> = {};
        let blocked: string | undefined;
        for (const d of depIds) {
          const r = await runOne(d, [...stack, id]);
          if (r.status !== "pass") { blocked = `needs ${d}, which is ${r.status}${r.reason ? ` (${r.reason})` : ""}`; break; }
          deps[d] = r.value;
        }
        const why = blocked ? null : missing(t ? t.features : fx!.features ?? []);
        if (blocked) out = { status: "skip", reason: blocked };
        else if (why) out = { status: "unsupported", reason: why };
        else {
          const ac = new AbortController();
          const ms = t?.def.timeoutMs ?? 30_000;
          let timer: Timer | undefined;
          const timeout = new Promise<never>((_, rej) => { timer = setTimeout(() => { ac.abort(); rej(new Error(`timeout after ${ms} ms`)); }, ms); });
          const ctx = makeCtx(ex, deps, ac.signal, notes);
          try {
            const value = await Promise.race([Promise.resolve(t ? t.def.test(ctx) : runFixture(fx!, ctx)), timeout]);
            out = { status: "pass", value };
          } finally { clearTimeout(timer); }
        }
      } catch (e) {
        const err = e as Error;
        out = e instanceof Unsupported ? { status: "unsupported", reason: err.message }
          : e instanceof SetupError ? { status: "error", reason: err.message, message: err.stack }
          : fx ? { status: "error", reason: `fixture ${id}: ${err.message}`, message: err.stack }
          : { status: "fail", message: cleanStack(err) };
      }
      done.set(id, out);
      if (t) {
        const r: Result = {
          suite: cell.suite.id, server: cell.server.id, test: id, status: out.status, reason: out.reason,
          message: [out.message, ...notes].filter(Boolean).join("\n") || undefined,
          anchors: anchorsOf(t.def.title), ms: Math.round(performance.now() - t0), line: lineOf(text, id), exchanges: ex,
        };
        results.push(r);
        cell.onTest?.({ status: out.status, name: t.def.title, ms: r.ms });
      }
      return out;
    };

    for (const f of flat) await runOne(f.id);
    // keep file order in the report
    return flat.map(f => results.find(r => r.test === f.id)!).filter(Boolean);
  },
};

/** truncate → resources (in key order, "@key" references resolved) → setup. */
async function runFixture(fx: FixtureDef, ctx: TestCtx): Promise<unknown> {
  if (fx.truncate?.length) await ctx.server.truncate(fx.truncate);
  const created: Record<string, Resource> = {};
  for (const [key, res] of Object.entries(fx.resources ?? {})) {
    const body = resolveRefs(structuredClone(res), created, key);
    const r = await ctx.server.create(body, { headers: { Prefer: "return=representation" } });
    if (r.status < 200 || r.status >= 300) throw new SetupError(`resources.${key}: create ${body.resourceType} → ${r.status}${r.text ? ": " + r.text.slice(0, 300) : ""}`);
    created[key] = r.body?.id ? r.body : ctx.ok(await ctx.server.read(body.resourceType, (r.headers.get("location") ?? "").replace(/\/_history.*$/, "").split("/").pop()!));
  }
  if (!fx.setup) return created;
  const value = await fx.setup(Object.assign(ctx, { resources: created }));
  return value === undefined ? created : value;
}

/** Replace { reference: "@key" } with { reference: "Type/id" } of an already created resource. */
function resolveRefs<T>(v: T, created: Record<string, Resource>, at: string): T {
  if (Array.isArray(v)) return v.map(x => resolveRefs(x, created, at)) as T;
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    for (const k of Object.keys(o)) {
      const x = o[k];
      if (k === "reference" && typeof x === "string" && x.startsWith("@")) {
        const t = created[x.slice(1)];
        if (!t) throw new SetupError(`resources.${at}: "${x}" is not an earlier resource of this fixture`);
        o[k] = `${t.resourceType}/${t.id}`;
      } else o[k] = resolveRefs(x, created, at);
    }
  }
  return v;
}

/** The assertion message plus the first stack line inside the suite (not fhirtone's own frames). */
function cleanStack(e: Error): string {
  const at = (e.stack ?? "").split("\n").filter(l => /^\s+at /.test(l) && !l.includes("/src/frameworks/") && !l.includes("node_modules")).slice(0, 2).join("\n");
  return `${e.message}${at ? "\n" + at : ""}`;
}
