// Where results are kept. A run writes through a Store; the UI and reports read through it.
//   store: "files"                          .fhirtone/reports/<runId>/{run.json,plan.json,cells.json,results.ndjson}
//   store: "sqlite:.fhirtone/results.db"    one SQLite file
//   store: "postgres://user:pw@host/db"     a Postgres database
//   store: ["files", "sqlite:…"]            write to all, read from the first
//
// Versioning: every server × suite pair of a run is a Cell. A cell records the exact suite version
// (git sha + spec version) and server version (software name/version from CapabilityStatement + git sha
// of the server adapter). Results always belong to a cell, so any result can be traced back to the
// versions that produced it, and "latest" / "history" are queries over cells.
import { isAbsolute, resolve } from "node:path";
import type { PlannedTest, Result, RunInfo, Status } from "../types";
import { fileStore } from "./files";
import { sqlStore } from "./sql";

export type Counts = Partial<Record<Status, number>>;

export interface CellRecord {
  runId: string;
  suite: string;
  server: string;
  suiteVersion?: string;    // semantic version of the suite
  suiteSha?: string;
  suiteSpec?: string;        // source spec as configured
  specVersion?: string;      // version of the spec / IG the suite tests
  serverSha?: string;        // git sha of the server adapter repo
  software?: string;         // CapabilityStatement.software.name
  softwareVersion?: string;  // CapabilityStatement.software.version
  fhirVersion?: string;
  startedAt: string;
  finishedAt?: string;
  counts: Counts;
}

export interface RunSummary { id: string; info: RunInfo; counts: Counts; done: number }
export interface RunData { info: RunInfo; plan: Record<string, PlannedTest[]>; results: Result[]; cells: CellRecord[] }

export interface Store {
  name: string;
  saveRun(info: RunInfo): Promise<void>;                               // insert or replace
  savePlan(runId: string, plan: Record<string, PlannedTest[]>): Promise<void>;
  saveCell(cell: CellRecord): Promise<void>;                           // insert or replace
  addResults(runId: string, results: Result[]): Promise<void>;
  listRuns(): Promise<RunSummary[]>;                                   // newest first
  getRun(id: string): Promise<RunData | null>;
  /** cells, newest first; filter by suite and/or server */
  cells(q?: { suite?: string; server?: string }): Promise<CellRecord[]>;
  results(runId: string, suite: string, server: string): Promise<Result[]>;
  close?(): Promise<void>;
}

/** Version label of the server side of a cell, e.g. "HAPI FHIR Server 8.8.0" or "aidbox@1a2b3c4". */
export const serverVersion = (c: CellRecord) =>
  c.softwareVersion ? [c.software, c.softwareVersion].filter(Boolean).join(" ") : `${c.server}@${c.serverSha?.slice(0, 7) ?? "?"}`;

export async function openStore(spec: string | string[] | undefined, baseDir: string, reportsDir: string): Promise<Store> {
  const specs = Array.isArray(spec) ? spec : [spec ?? "files"];
  const stores = await Promise.all(specs.map(s => openOne(s, baseDir, reportsDir)));
  return stores.length === 1 ? stores[0] : multi(stores);
}

async function openOne(spec: string, baseDir: string, reportsDir: string): Promise<Store> {
  if (spec === "files") return fileStore(reportsDir);
  if (spec.startsWith("files:")) return fileStore(abs(spec.slice(6), baseDir));
  if (spec.startsWith("sqlite:")) return sqlStore({ sqlite: abs(spec.slice(7), baseDir) });
  if (/^postgres(ql)?:\/\//.test(spec)) return sqlStore({ postgres: spec });
  throw new Error(`unknown store "${spec}" (use files, files:<dir>, sqlite:<file>, postgres://…)`);
}
const abs = (p: string, base: string) => isAbsolute(p) ? p : resolve(base, p);

/** Write to every store, read from the first. */
function multi(stores: Store[]): Store {
  const all = (f: (s: Store) => Promise<void>) => Promise.all(stores.map(f)).then(() => {});
  const [first] = stores;
  return {
    name: stores.map(s => s.name).join(" + "),
    saveRun: i => all(s => s.saveRun(i)),
    savePlan: (id, p) => all(s => s.savePlan(id, p)),
    saveCell: c => all(s => s.saveCell(c)),
    addResults: (id, r) => all(s => s.addResults(id, r)),
    listRuns: () => first.listRuns(),
    getRun: id => first.getRun(id),
    cells: q => first.cells(q),
    results: (id, su, sv) => first.results(id, su, sv),
    close: () => all(s => s.close?.() ?? Promise.resolve()),
  };
}

/** Copy every run from one store into another (e.g. old file reports into SQLite). */
export async function copyStore(from: Store, to: Store, log = (m: string) => console.error(m)) {
  let n = 0;
  for (const r of (await from.listRuns()).reverse()) {
    const d = await from.getRun(r.id);
    if (!d) continue;
    await to.saveRun(d.info);
    await to.savePlan(r.id, d.plan);
    for (const c of d.cells) await to.saveCell(c);
    await to.addResults(r.id, d.results);
    log(`copied ${r.id}: ${d.results.length} results, ${d.cells.length} cells`);
    n++;
  }
  return n;
}

/** Cells of a run derived from run.json + results, for runs written before cells were recorded. */
export function deriveCells(info: RunInfo, results: Result[]): CellRecord[] {
  const out: CellRecord[] = [];
  for (const sv of info.servers) for (const su of info.suites) {
    const mine = results.filter(r => r.server === sv.id && r.suite === su.id);
    if (!mine.length) continue;
    const counts: Counts = {};
    for (const r of mine) counts[r.status] = (counts[r.status] ?? 0) + 1;
    out.push({
      runId: info.runId, suite: su.id, server: sv.id,
      suiteVersion: su.version, suiteSha: su.source.sha, suiteSpec: su.source.spec, specVersion: su.spec?.version,
      serverSha: sv.source.sha, software: sv.software?.name, softwareVersion: sv.software?.version, fhirVersion: sv.fhirVersion,
      startedAt: info.startedAt, finishedAt: info.finishedAt ?? info.startedAt, counts,
    });
  }
  return out;
}
