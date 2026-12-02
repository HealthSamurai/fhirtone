// bun test --preload: builds the server under test for this cell and exposes it to "fhirtone".
// Cell is passed as a JSON file path in FHIRTONE_CELL.
import { makeHttp, recordFetch } from "./http";
import { FHIRServer, isServerClass } from "./server";
import { unmet } from "./caps";
import type { Resource, Res, CallOpts, LegacyServer, Capabilities, Exchange, ServerAdmin, ServerDef } from "./types";
import type { FhirtoneGlobal } from "./sdk";
import { afterAll, afterEach } from "bun:test";
import { writeFileSync } from "node:fs";

interface CellFile { plan: boolean; sidecar: string; server?: { id: string; dir: string; baseUrl: string; caps: Capabilities; fhirVersion: string; runId: string; fields?: Record<string, unknown> } }

const cell: CellFile = JSON.parse(await Bun.file(process.env.FHIRTONE_CELL!).text());
// HTTP calls of the running test. After each test they are stored under a sequence number and a marker
// "::fhirtone-ex <n>" goes to stderr right before bun prints "(pass|fail) <name>", so the framework can pair them.
let current: Exchange[] = [];
const exchanges: Record<number, Exchange[]> = {};
let seq = 0;
const record = (x: Exchange) => { if (current.length < 200) current.push(x); };
const state: FhirtoneGlobal = { server: null, plan: cell.plan, notes: [], unmet: () => null };
Object.assign(globalThis, { __fhirtone: state });

const exp0 = cell.server ? (await import(`${cell.server.dir}/server.ts`)).default : null;
if (cell.server && isServerClass(exp0)) {
  // Class server: a fresh instance with the fields start() set in the runner; fetch recorded.
  const s = cell.server;
  const inst = new exp0();
  Object.assign(inst, s.fields ?? {}, { id: s.id });
  const own = inst.fetch.bind(inst);
  inst.fetch = recordFetch(own, record);
  // Old API for suites not migrated yet: callGET/…, admin.load, caps.
  // Bridge the class adapter's protected loader for unmigrated suites only.
  const adminDef = { load: (rs: Resource[]) => inst["putAll"](rs) };
  Object.assign(inst, legacyCalls(inst.fetch), { admin: adminDef, ext: {}, caps: s.caps, fhirVersion: s.fhirVersion });
  state.server = inst;
  state.unmet = need => unmet(need, s.caps, adminDef, {}, inst);
} else if (cell.server) {
  const s = cell.server;
  let http = makeHttp(s.baseUrl, undefined, record);
  const exp = (await import(`${s.dir}/server.ts`)).default;
  const def: ServerDef = typeof exp === "function" ? exp({ dir: s.dir, runId: s.runId, log: (m: string) => console.error(`[${s.id}] ${m}`), http: () => http }) : exp;
  await def.login?.(s.baseUrl);
  http = makeHttp(s.baseUrl, def.headers ?? (() => ({})), record);
  const adminDef = def.admin ?? {};
  const admin = new Proxy(adminDef, {
    get(t, k: string) {
      const member: unknown = Reflect.get(t, k);
      if (typeof member === "function") return member.bind(t);
      return () => { throw new Error(`server ${s.id} has no admin.${k} — gate the test with requires("admin.${k}")`); };
    },
  }) as Required<ServerAdmin>;
  const extDef = (def.ext ?? {}) as Record<string, unknown>;
  const ext = new Proxy(extDef, {
    get(t, k: string) {
      if (k in t) return t[k];
      throw new Error(`server ${s.id} has no extension ${k} — gate the test with requires("ext.${k}")`);
    },
  }) as LegacyServer["ext"];
  // New API on top of the old server: a FHIRServer whose fetch is the old recorded client.
  const h = http;
  const inst = new (class extends FHIRServer { fetch(input: RequestInfo | URL, init?: RequestInit) { return h.fetch(input, init); } })();
  Object.assign(inst, { ...http, id: s.id, fhirVersion: s.fhirVersion, caps: s.caps, admin, ext });
  if (adminDef.reset) inst.truncate = async () => admin.reset();
  if (adminDef.load) inst.import = async (files: string[]) => { const rs = readNdjson(files); await admin.load(rs); return { count: rs.length }; };
  state.server = inst;
  state.unmet = need => unmet(need, s.caps, adminDef, extDef);
}

// Notes accumulate over all files of this bun test process; rewritten after every file.
afterEach(() => {
  if (!cell.server) return;
  const n = ++seq;
  exchanges[n] = current; current = [];
  process.stderr.write(`::fhirtone-ex ${n}\n`);
});
afterAll(() => {
  writeFileSync(cell.sidecar, JSON.stringify(state.notes));
  if (cell.server) writeFileSync(cell.sidecar.replace(/notes\.json$/, "exchanges.json"), JSON.stringify(exchanges));
});

/** The old callGET/POST/PUT/DELETE API over a fetch (relative paths resolve inside it). */
function legacyCalls(f: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>) {
  async function call(method: string, path: string, body?: unknown, opts: CallOpts = {}): Promise<Res> {
    let url = path.replace(/^\//, "");
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(opts.query ?? {})) for (const one of Array.isArray(v) ? v : [v]) q.append(k, one);
    if (q.size) url += (url.includes("?") ? "&" : "?") + q;
    const headers: Record<string, string> = { accept: "application/fhir+json", ...(body !== undefined ? { "content-type": "application/fhir+json" } : {}), ...opts.headers };
    const r = await f(url, { method, headers, redirect: "manual", body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body) });
    const text = await r.text();
    return { status: r.status, headers: r.headers, body: text, json<T = unknown>() { try { return JSON.parse(text) as T; } catch { throw new Error(`${method} ${path}: response is not JSON (status ${r.status}): ${text.slice(0, 200)}`); } } };
  }
  return {
    call, callGET: (p: string, o?: CallOpts) => call("GET", p, undefined, o), callPOST: (p: string, b?: unknown, o?: CallOpts) => call("POST", p, b, o),
    callPUT: (p: string, b?: unknown, o?: CallOpts) => call("PUT", p, b, o), callDELETE: (p: string, o?: CallOpts) => call("DELETE", p, undefined, o),
  };
}

function readNdjson(files: string[]): Resource[] {
  const { readFileSync } = require("node:fs") as typeof import("node:fs");
  return files.flatMap(f => readFileSync(f, "utf8").split("\n").filter(l => l.trim()).map(l => JSON.parse(l)));
}
