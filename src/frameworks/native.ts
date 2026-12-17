// Framework "native": each cases/<id>.ts of a suite package exports a TestSuite object made by defineCase
// (a legacy suite.ts exports one for the whole suite). Runs in the runner's process:
// for each test, test(ctx) is called with the server instance — no bun test, no preload, no JUnit.
import { expect } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve, join, relative } from "node:path";
import { anchorsOf } from "../junit";
import { cut, recordFetch, redactHeaders } from "../http";
import { openReceiver, type Receiver, type ReceiverOpts } from "../receiver";
import { alternatives, checkFeature, FeatureError, unmet } from "../caps";
import { makeGen } from "../gen";
import { is } from "../is";
import { match, explain } from "../match";

class MatchError extends Error { name = "MatchError"; }
import { SetupError, Unsupported, quotesOf, type FixtureDef, type TestCtx, type TestDef, type TestInfo, type TestSuite } from "../suite";
import type { FHIRServer, FHIRResponse } from "../server";
import type { Cell, Exchange, Framework, PlannedTest, Result, Resource, Step, Stored, Suite } from "../types";

/** A value as JSON for a step in the report, cut to 2000 chars; functions and cycles do not throw. */
function short(v: unknown): string {
  let s: string;
  try { s = JSON.stringify(v, (_, x) => typeof x === "function" ? `[function ${x.name || ""}]` : x instanceof Headers ? Object.fromEntries(x) : typeof x === "bigint" ? String(x) : x) ?? String(v); }
  catch { s = String(v); }
  return s.length > 2000 ? s.slice(0, 2000) + "…" : s;
}

interface Flat { id: string; features: string[]; def: TestDef }

/** Tests of a suite in file order (one flat level). */
function flatten(tests: TestSuite["tests"]): Flat[] {
  return Object.entries(tests).map(([id, t]) => {
    if (typeof t?.test !== "function") throw new Error(`tests.${id}: not a test (needs test(ctx))`);
    return { id, features: t.features ?? [], def: t };
  });
}

/** ctx.test: what the test declares, read-only. */
const infoOf = (id: string, t: TestDef): TestInfo => Object.freeze({
  id, title: t.title, spec: t.spec, quote: quotesOf(t.quote), ...(t.level ? { level: t.level } : {}), features: t.features ?? [], tags: t.tags ?? [], fixtures: t.fixtures ?? [],
  readOnly: t.readOnly === true, after: t.after ?? [], timeoutMs: t.timeoutMs, data: t.data ?? {},
});

/** One file of tests: a case of a suite package (prefix "<case>/") or a legacy suite.ts (no prefix). */
export interface Unit { case?: string; prefix: string; def: TestSuite; file: string; text: string }

export async function load(suite: Suite): Promise<Unit[]> {
  const files = suite.cases ? suite.cases.map(c => ({ case: c, prefix: `${c}/`, file: join(suite.dir, "cases", `${c}.ts`) }))
    : [{ case: undefined, prefix: "", file: join(suite.dir, "suite.ts") }];
  return Promise.all(files.map(async f => {
    const def = (await import(f.file)).default as TestSuite;
    if (!def || typeof def.tests !== "object") throw new Error(`${relative(suite.dir, f.file)}: default export must be defineCase({ title, tests })`);
    return { ...f, def, text: readFileSync(f.file, "utf8") };
  }));
}

/** Line of `id:` / `"id":` in the file — where the test is defined. */
function lineOf(text: string, id: string): number | undefined {
  const re = new RegExp(`^\\s*(?:"${id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"|${/^[A-Za-z_$][\w$]*$/.test(id) ? id : "\\0"})\\s*:`);
  const lines = text.split("\n");
  const i = lines.findIndex(l => re.test(l));
  return i >= 0 ? i + 1 : undefined;
}

/** Full URL of the rule a test checks: its spec (or its case's), resolved against the suite's spec.canonical.
 *  "http.html#read" + "http://hl7.org/fhir/R4" → "http://hl7.org/fhir/R4/http.html#read"; full URLs stay as they are. */
export function specUrl(suite: Pick<Suite, "spec">, test?: string, unit?: TestSuite["spec"]): string | undefined {
  const own = test ?? (typeof unit === "string" ? unit : undefined);
  if (!own) return undefined;
  if (/^[a-z][\w+.-]*:/i.test(own)) return own;
  const base = suite.spec?.canonical;
  return base ? new URL(own, base.endsWith("/") ? base : base + "/").href : own;
}

/** Is this test selected by suite.only? "date" selects "date" and "date.eq-date"; "crud" selects "crud/read". */
export const selected = (only: string[] | undefined, id: string) => !only?.length || only.some(o => id === o || id.startsWith(o + ".") || id.startsWith(o + "/"));

export const isNativeSuite = (def: unknown) => !!def && typeof (def as TestSuite).tests === "object" && !Array.isArray((def as TestSuite).tests);

export const nativeFramework: Framework = {
  id: "native",

  async plan(suite) {
    return (await load(suite)).flatMap(({ case: c, prefix, def, file, text }) => {
      const rel = relative(suite.dir, file);
      return flatten(def.tests).filter(f => selected(suite.only, prefix + f.id))
        .map(f => ({ id: prefix + f.id, ...(c ? { case: c } : {}), file: rel, path: [], title: f.def.title, anchors: anchorsOf(f.def.title), spec: specUrl(suite, f.def.spec, def.spec), ...(f.def.level ? { level: f.def.level } : {}), ...(f.def.quote ? { quote: quotesOf(f.def.quote).map(q => ({ text: q.text, ...(q.spec ? { spec: specUrl(suite, q.spec) } : {}), ...(q.author ? { author: q.author } : {}) })) } : {}), line: lineOf(text, f.id) }));
    });
  },

  async run(cell: Cell) {
    if (!cell.inst) throw new Error("native suites need a server instance");
    const out: Result[] = [];
    for (const u of await load(cell.suite)) if (flatten(u.def.tests).some(f => selected(cell.suite.only, u.prefix + f.id))) out.push(...await runUnit(cell, u));
    return out;
  },
};

/** Run one file of tests on one server: its own fixtures, data and cleanup. */
async function runUnit(cell: Cell, { prefix, def, text }: Unit): Promise<Result[]> {
    const server = cell.inst!;
    const flat = flatten(def.tests);
    const byId = new Map(flat.map(f => [f.id, f]));
    const fixtures = def.fixtures ?? {};
    const caps = cell.server.caps;
    const done = new Map<string, { status: Result["status"]; value?: unknown; reason?: string }>();
    const results: Result[] = [];

    /** Features → why not met (unsupported), or null. Undeclared optional flags go to notes and the test runs.
     *  A mistake in a feature (unknown kind, code, flag) throws SetupError → the test is an error. */
    const missing = (features: string[], notes: string[] = []) => {
      const one = (f: string): string | null => {
        if (!f.includes(":")) return unmet(f, caps, {}, {}, server);   // "restart", "sof.sql": a method of the server class
        try {
          const a = checkFeature(f, caps);
          if (a.answer === "undeclared") notes.push(`${f}: ${a.reason}`);
          return a.answer === "no" ? a.reason : null;
        } catch (e) {
          if (e instanceof FeatureError) throw new SetupError(e.message);
          throw e;
        }
      };
      const why = features.map(f => {
        const alts = alternatives(f);                                    // "op:sql-run or viewRun": any one will do
        if (alts.length < 2) return one(f);
        const ws = alts.map(one);
        return ws.includes(null) ? null : ws.join("; ");
      }).filter(Boolean);
      return why.length ? why.join("; ") : null;
    };

    /** Everything the suite created on this server ("Type/id"), from 201 + Location and transaction responses.
     *  Deleted at the end of the suite, newest first, unless suite.cleanup === false. */
    const created: string[] = [];
    const typeId = (loc: string) => loc.match(/([A-Z][A-Za-z]+\/[A-Za-z0-9\-.]{1,64})(?:\/_history\/[^/]+)?\/?$/)?.[1];
    const track = (x: Exchange) => {
      if (x.status === 201 && x.resHeaders?.location) { const t = typeId(x.resHeaders.location); if (t) created.push(t); }
      if (x.method === "POST" && x.status === 200 && x.resBody?.includes("-response")) {
        try { for (const e of JSON.parse(x.resBody).entry ?? []) if (/^201/.test(e.response?.status ?? "") && e.response?.location) { const t = typeId(e.response.location); if (t) created.push(t); } } catch {}
      }
    };

    // A cell has one generator: fixtures and tests must not restart its counter.
    const gen = makeGen(crypto.randomUUID());
    /** ctx for one test or fixture; its server records calls into `ex`. */
    const makeCtx = (ex: Exchange[], fixtures: Record<string, unknown>, signal: AbortSignal, notes: string[], data: Record<string, unknown>, opened: Receiver[], audit?: (method: string, url: string) => void, steps: Step[] = []): TestCtx => {
      const s = Object.create(server) as FHIRServer;
      // ctx.fns call in progress: its HTTP calls are filed under it; a helper calling another helper stays one step
      let step: number | undefined;
      const raw = fhirDefaults(recordFetch((input, init) => {
        audit?.((init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase(), input instanceof Request ? input.url : String(input));
        signal.throwIfAborted();
        const requested = init?.signal ?? (input instanceof Request ? input.signal : undefined);
        const active = requested ? AbortSignal.any([signal, requested]) : signal;
        return server.fetch(input, { ...init, signal: active });
      }, x => { if (ex.length < 200) ex.push(step === undefined ? x : { ...x, step }); track(x); }));
      s.onImportWrite = (type, id) => created.push(`${type}/${id}`);
      s.fetch = def.config?.json === false ? raw : withJsonBody(raw);
      const ctx = {
        server: s, expect, fixtures, signal, is, gen,
        ok<T>(r: FHIRResponse<T>): T {
          if (r.status >= 200 && r.status < 300) {
            if (r.body === null) throw new SetupError(`HTTP ${r.status}: expected a JSON response body`);
            return r.body;
          }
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
        async receiver(o: ReceiverOpts = {}) {
          // what the server sends is evidence too: an "incoming" exchange next to the test's own calls
          const r = openReceiver({ ...o, signal, onIncoming: x => {
            if (ex.length < 200) ex.push({ method: x.method, url: new URL(x.path, r.url).href, reqHeaders: redactHeaders(x.headers), reqBody: x.text ? cut(x.text) : undefined, status: o.status ?? 200, ms: 0, note: "incoming" });
          } });
          opened.push(r);
          return r;
        },
        data,
        file: suiteFileReader(cell.suite.dir),
        log(msg: string, value?: unknown) { notes.push(value === undefined ? msg : `${msg} ${JSON.stringify(value)}`); },
      } as TestCtx & { fns?: Record<string, (...args: never[]) => unknown> };
      if (def.fns || def.plain) ctx.fns = Object.freeze(Object.fromEntries([...Object.entries(def.plain ?? {}), ...Object.entries(def.fns ?? {}).map(([name, f]) => [name, (...args: unknown[]) => {
        if (step !== undefined) return f(ctx, ...(args as never[]));
        const i = step = steps.length;
        const st: Step = { name, args: short(args), ms: 0 };
        if (steps.length < 200) steps.push(st);
        const t0 = performance.now();
        const end = (v: unknown, e?: unknown) => {
          st.ms = Math.round(performance.now() - t0);
          if (e !== undefined) st.error = e instanceof Error ? e.message : String(e); else if (v !== undefined) st.result = short(v);
          if (step === i) step = undefined;
        };
        try {
          const v = f(ctx, ...(args as never[]));
          if (v instanceof Promise) return v.then(r => { end(r); return r; }, e => { end(undefined, e); throw e; });
          end(v); return v;
        } catch (e) { end(undefined, e); throw e; }
      }] as const)]));
      return ctx;
    };

    type Out = { status: Result["status"]; value?: unknown; reason?: string; message?: string; ex?: Exchange[] };

    /** Call fn(ctx) with a timeout; ctx records HTTP calls into ex. */
    const call = async (fn: (ctx: TestCtx) => unknown, fx: Record<string, unknown>, ex: Exchange[], notes: string[], ms: number, data: Record<string, unknown> = def.data ?? {}, audit?: (method: string, url: string) => void, steps?: Step[]) => {
      const ac = new AbortController();
      const opened: Receiver[] = [];
      let timer: Timer | undefined;
      const timeout = new Promise<never>((_, rej) => { timer = setTimeout(() => { ac.abort(); rej(new Error(`timeout after ${ms} ms`)); }, ms); });
      try { return await Promise.race([Promise.resolve(fn(makeCtx(ex, fx, ac.signal, notes, data, opened, audit, steps))), timeout]); }
      finally { clearTimeout(timer); for (const r of opened) r.close(); }
    };

    /** Set up the listed fixtures (each once per server). Returns their values, or why a test cannot run. */
    const fixturesFor = async (keys: string[], stack: string[], ex: Exchange[]): Promise<{ values: Record<string, unknown> } | { blocked: Out }> => {
      const values: Record<string, unknown> = {};
      for (const k of keys) {
        const r = await setupFixture(k, stack);
        // the fixture's calls go first in the test's report, marked as setup
        for (const x of r.ex ?? []) if (ex.length < 200) ex.push({ ...x, note: x.note ?? `fixture ${k}` });
        if (r.status !== "pass") return { blocked: { status: r.status === "unsupported" ? "unsupported" : "error", reason: `fixture ${k}: ${r.reason ?? r.status}`, message: r.message } };
        values[k] = r.value;
      }
      return { values };
    };

    const fixtureDone = new Map<string, Promise<Out>>();
    const setupFixture = (key: string, stack: string[]): Promise<Out> => {
      if (stack.includes(key)) return Promise.resolve({ status: "error", reason: `fixture cycle: ${[...stack, key].join(" → ")}` });
      const have = fixtureDone.get(key);
      if (have) return have;
      const p = (async (): Promise<Out> => {
        const fx = fixtures[key];
        if (!fx) return { status: "error", reason: `no fixture "${key}" in this suite` };
        const ex: Exchange[] = [];
        try {
          const why = missing(fx.features ?? []);
          if (why) return { status: "unsupported", reason: why };
          const got = await fixturesFor(fx.fixtures ?? [], [...stack, key], ex);
          if ("blocked" in got) return { ...got.blocked, ex };
          return { status: "pass", value: await call(ctx => runFixture(fx, ctx, cell.suite.dir), got.values, ex, [], 60_000), ex };
        } catch (e) {
          const err = e as Error;
          return e instanceof Unsupported ? { status: "unsupported", reason: err.message, ex } : { status: "error", reason: err.message, message: err.stack, ex };
        }
      })();
      fixtureDone.set(key, p);
      return p;
    };

    /** Run a test once per server (memoized): `after` tests first, then features, fixtures, the test itself. */
    const runOne = async (id: string, stack: string[] = []): Promise<Out> => {
      const have = done.get(id);
      if (have) return have;
      if (stack.includes(id)) throw new SetupError(`"after" cycle: ${[...stack, id].join(" → ")}`);
      const t = byId.get(id);
      if (!t) throw new SetupError(`after: no test "${id}" in this ${prefix ? "case" : "suite"}`);
      for (const a of t.def.after ?? []) await runOne(a, [...stack, id]);
      const t0 = performance.now();
      const ex: Exchange[] = [];
      const steps: Step[] = [];
      const notes: string[] = [];
      let wrote: string | undefined;
      const audit = (method: string, url: string) => {
        const target = cell.server.baseUrl ? new URL(url, cell.server.baseUrl.replace(/\/?$/, "/")).href : url;
        if (!wrote && !isRead(method, target, def.config?.safe)) wrote = `${method} ${target}`;
      };
      let out: Out;
      try {
        const why = missing(t.features, notes);
        if (why) out = { status: "unsupported", reason: why };
        else {
          const got = await fixturesFor(t.def.fixtures ?? [], [], ex);
          out = "blocked" in got ? got.blocked
            : { status: "pass", value: await call(ctx => t.def.test(Object.assign(ctx, { test: infoOf(prefix + t.id, t.def) })), got.values, ex, notes, t.def.timeoutMs ?? cell.suite.timeoutMs ?? 30_000, { ...def.data, ...t.def.data }, t.def.readOnly ? audit : undefined, steps) };
        }
      } catch (e) {
        const err = e as Error;
        out = e instanceof Unsupported ? { status: "unsupported", reason: err.message }
          : e instanceof SetupError ? { status: "error", reason: err.message, message: err.stack }
          : { status: "fail", message: cleanStack(err) };
      }
      if (wrote && out.status === "pass") out = { status: "fail", reason: "readOnly test wrote", message: `readOnly test sent ${wrote}` };
      done.set(id, out);
      {
        const r: Result = {
          suite: cell.suite.id, server: cell.server.id, test: prefix + id, status: out.status, reason: out.reason,
          message: [out.message, ...notes].filter(Boolean).join("\n") || undefined,
          anchors: anchorsOf(t.def.title), spec: specUrl(cell.suite, t.def.spec, def.spec), ms: Math.round(performance.now() - t0), line: lineOf(text, id), exchanges: ex, ...(steps.length ? { steps } : {}),
        };
        results.push(r);
        cell.onTest?.({ status: out.status, name: t.def.title, ms: r.ms });
      }
      return out;
    };

    for (const f of flat) if (selected(cell.suite.only, prefix + f.id)) await runOne(f.id);

    if (def.cleanup !== false && !process.env.FHIRTONE_KEEP && created.length) {
      let failed = 0;
      const targets = new Set(created.reverse());
      for (const t of targets) {
        const [type, id] = t.split("/");
        try { await server.cleanupResource(type, id); } catch { failed++; }
      }
      cell.log?.(`cleanup: deleted ${targets.size - failed} of ${targets.size} created/imported resources${failed ? ` (${failed} could not be deleted)` : ""}`);
    }
    // keep file order in the report
    return flat.filter(f => selected(cell.suite.only, prefix + f.id)).map(f => results.find(r => r.test === prefix + f.id)!).filter(Boolean);
}

/** Parse fixture files at the IO boundary; JSON values have no implicit schema. */
function suiteFileReader(dir: string): TestCtx["file"] {
  function read(path: `${string}.ndjson`): Promise<unknown[]>;
  function read(path: `${string}.${"txt" | "csv" | "sql" | "xml" | "md"}`): Promise<string>;
  function read(path: string): Promise<unknown>;
  async function read(path: string): Promise<unknown> {
    const text = readFileSync(join(dir, path), "utf8");
    if (path.endsWith(".ndjson")) return text.split("\n").filter(l => l.trim()).map((line): unknown => JSON.parse(line));
    if (path.endsWith(".json")) return JSON.parse(text);
    return text;
  }
  return read;
}

/** Response with `body` = parsed JSON (when the answer is JSON); the stream stays readable through r.json()/r.text(). */
function withJsonBody(f: (i: RequestInfo | URL, init?: RequestInit) => Promise<Response>) {
  return async (input: RequestInfo | URL, init?: RequestInit) => {
    const r = await f(input, init);
    const text = await r.clone().text();
    let parsed: unknown = null;
    if (text.trim()) try { parsed = JSON.parse(text); } catch { parsed = null; }
    Object.defineProperty(r, "body", { value: parsed, enumerable: true });
    return r;
  };
}

/** A request without side effects: GET, HEAD, OPTIONS, POST to _search, or a POST the suite declared safe. */
const isRead = (method: string, url: string, safe: RegExp[] = []) => ["GET", "HEAD", "OPTIONS"].includes(method) ||
  (method === "POST" && (new URL(url, "http://adapter.invalid/").pathname.endsWith("/_search") || safe.some(re => new RegExp(re).test(url))));

/** Default headers for FHIR: accept application/fhir+json, and the same content-type when there is a body.
 *  Headers given by the caller win. */
function fhirDefaults(f: (i: RequestInfo | URL, init?: RequestInit) => Promise<Response>) {
  return (input: RequestInfo | URL, init: RequestInit = {}) => {
    const h = new Headers(input instanceof Request ? input.headers : undefined);
    for (const [k, v] of new Headers(init.headers)) h.set(k, v);
    if (!h.has("accept")) h.set("accept", "application/fhir+json");
    if (init.body != null && !h.has("content-type")) h.set("content-type", "application/fhir+json");
    return f(input, { ...init, headers: h });
  };
}

/** truncate → import → resources (in key order, "@key" references resolved) → setup. */
async function runFixture(fx: FixtureDef, ctx: TestCtx, suiteDir: string): Promise<unknown> {
  if (fx.truncate?.length) await ctx.server.truncate(fx.truncate);
  if (fx.import?.length) await ctx.server.import(fx.import.map(f => /^(?:https?:|git\+)/.test(f) ? f : resolve(suiteDir, f)));
  const created: Record<string, Stored> = {};
  for (const [key, res] of Object.entries(fx.resources ?? {})) {
    const body = resolveRefs(structuredClone(res), created, key);
    const r = await ctx.server.create(body, { headers: { Prefer: "return=representation" } });
    if (r.status < 200 || r.status >= 300) throw new SetupError(`resources.${key}: create ${body.resourceType} → ${r.status}${r.text ? ": " + r.text.slice(0, 300) : ""}`);
    let saved = r.body;
    if (!saved?.id) {
      const id = (r.headers.get("location") ?? r.headers.get("content-location") ?? "").replace(/\/_history.*$/, "").split("/").pop();
      if (!id) throw new SetupError(`resources.${key}: create returned neither an id nor a Location`);
      saved = ctx.ok(await ctx.server.read(body.resourceType, id));
    }
    if (!saved || typeof saved.id !== "string" || !saved.id || saved.resourceType !== body.resourceType)
      throw new SetupError(`resources.${key}: expected a stored ${body.resourceType} with an id`);
    created[key] = { ...saved, id: saved.id };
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
