// bun test --preload: builds the server under test for this cell and exposes it to "fhirtone".
// Cell is passed as a JSON file path in FHIRTONE_CELL.
import { makeHttp } from "./http";
import { unmet } from "./caps";
import type { BoundServer, Capabilities, ServerAdmin, ServerDef } from "./types";
import type { FhirtoneGlobal } from "./sdk";
import { afterAll } from "bun:test";
import { writeFileSync } from "node:fs";

interface CellFile { plan: boolean; sidecar: string; server?: { id: string; dir: string; baseUrl: string; caps: Capabilities; fhirVersion: string; runId: string } }

const cell: CellFile = JSON.parse(await Bun.file(process.env.FHIRTONE_CELL!).text());
const state: FhirtoneGlobal = { server: null, plan: cell.plan, notes: [], unmet: () => null };
(globalThis as any).__fhirtone = state;

if (cell.server) {
  const s = cell.server;
  let http = makeHttp(s.baseUrl);
  const exp = (await import(`${s.dir}/server.ts`)).default;
  const def: ServerDef = typeof exp === "function" ? exp({ dir: s.dir, runId: s.runId, log: (m: string) => console.error(`[${s.id}] ${m}`), http: () => http }) : exp;
  http = makeHttp(s.baseUrl, def.headers ?? (() => ({})));
  const adminDef = (def.admin ?? {}) as Record<string, any>;
  const admin = new Proxy(adminDef, {
    get(t, k: string) {
      if (typeof t[k] === "function") return t[k].bind(t);
      return () => { throw new Error(`server ${s.id} has no admin.${k} — gate the test with requires("admin.${k}")`); };
    },
  }) as Required<ServerAdmin>;
  const bound: BoundServer = { ...http, id: s.id, fhirVersion: s.fhirVersion, caps: s.caps, admin };
  state.server = bound;
  state.unmet = need => unmet(need, s.caps, adminDef);
}

// Notes accumulate over all files of this bun test process; rewritten after every file.
afterAll(() => { writeFileSync(cell.sidecar, JSON.stringify(state.notes)); });
