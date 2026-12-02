// bun test --preload: builds the server under test for this cell and exposes it to "fhirtone".
// Cell is passed as a JSON file path in FHIRTONE_CELL.
import { makeHttp, recordFetch } from "./http";
import { isServerClass } from "./server";
import { unmet } from "./caps";
import type { LegacyServer, Capabilities, Exchange, ServerAdmin, ServerDef } from "./types";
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
(globalThis as any).__fhirtone = state;

const exp0 = cell.server ? (await import(`${cell.server.dir}/server.ts`)).default : null;
if (cell.server && isServerClass(exp0)) {
  // Class server: a fresh instance with the fields start() set in the runner; fetch recorded.
  const s = cell.server;
  const inst = new exp0();
  Object.assign(inst, s.fields ?? {}, { id: s.id });
  const own = inst.fetch.bind(inst);
  inst.fetch = recordFetch(own, record);
  state.server = inst;
  state.unmet = need => unmet(need, s.caps, {}, {}, inst);
} else if (cell.server) {
  const s = cell.server;
  let http = makeHttp(s.baseUrl, undefined, record);
  const exp = (await import(`${s.dir}/server.ts`)).default;
  const def: ServerDef = typeof exp === "function" ? exp({ dir: s.dir, runId: s.runId, log: (m: string) => console.error(`[${s.id}] ${m}`), http: () => http }) : exp;
  await def.login?.(s.baseUrl);
  http = makeHttp(s.baseUrl, def.headers ?? (() => ({})), record);
  const adminDef = (def.admin ?? {}) as Record<string, any>;
  const admin = new Proxy(adminDef, {
    get(t, k: string) {
      if (typeof t[k] === "function") return t[k].bind(t);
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
  const bound: LegacyServer = { ...http, id: s.id, fhirVersion: s.fhirVersion, caps: s.caps, admin, ext };
  state.server = bound;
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
