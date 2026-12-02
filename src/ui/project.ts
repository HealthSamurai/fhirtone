import type { PlannedTest, SourceInfo, Result } from "../types";
import { anchorsOf } from "../junit";
import { serverVersion, type Store, type CellRecord } from "../store";

// Cut a one-line failure message at a word boundary and mark the cut with an ellipsis.
const shorten = (s?: string, max = 240) => {
  if (!s || s.length <= max) return s;
  const cut = s.slice(0, max), space = cut.lastIndexOf(" ");
  return (space > max * 0.6 ? cut.slice(0, space) : cut) + " …";
};

// Results across runs. `pick` = columns: "hapi" (latest of every suite) or "hapi@<runId>" (that run).
// The same server may appear twice with different runs to compare versions.
export async function project(store: Pick<Store, "cells" | "getRun">, pick: string[]) {
  const all = await store.cells();
  const servers = [...new Set(all.map(c => c.server))].sort();
  const versions: Record<string, { runId: string; at: string; label: string; suites: string[] }[]> = Object.create(null);
  for (const c of all) {
    const list = (versions[c.server] ??= []);
    let v = list.find(x => x.runId === c.runId);
    if (!v) list.push(v = { runId: c.runId, at: c.finishedAt ?? c.startedAt, label: serverVersion(c), suites: [] });
    v.suites.push(c.suite);
  }
  const cols = (pick.length ? pick : servers).map(p => {
    const [server, runId] = p.split("@");
    const cells: Record<string, CellRecord> = Object.create(null);
    for (const c of all) if (c.server === server && (!runId || c.runId === runId) && !cells[c.suite]) cells[c.suite] = c; // newest first
    return { key: p, server, runId: runId ?? null, cells };
  }).filter(c => Object.keys(c.cells).length);
  // rows: per suite, the plan of the newest run among the chosen cells
  const suites: Record<string, { plan: PlannedTest[]; source?: SourceInfo; canonical?: string; at: string; runId: string }> = Object.create(null);
  const runs = new Map<string, Awaited<ReturnType<Store["getRun"]>>>();
  const getRun = async (id: string) => { if (!runs.has(id)) runs.set(id, await store.getRun(id)); return runs.get(id)!; };
  const res: (Pick<Result,"suite"|"test"|"anchors"|"status"|"message"|"reason"> & {col:string})[] = [];
  for (const col of cols) for (const c of Object.values(col.cells)) {
    const d = await getRun(c.runId);
    if (!d) continue;
    for (const r of d.results) if (r.suite === c.suite && r.server === c.server) {
      res.push({ suite: r.suite, test: r.test, col: col.key, status: r.status, reason: r.reason, message: shorten(r.message?.split(/\n\s+at /)[0]?.replace(/\s+/g," ")), anchors: r.anchors });
    }
    if (!suites[c.suite] || suites[c.suite].at < d.info.startedAt) {
      const meta = d.info.suites.find(s => s.id === c.suite);
      suites[c.suite] = { plan: (d.plan[c.suite] ?? []).map(t => ({...t, anchors: t.anchors?.length ? t.anchors : anchorsOf(t.title || t.id)})), source: meta?.source, canonical: meta?.spec?.canonical, at: d.info.startedAt, runId: c.runId };
    }
  }
  return { servers, versions, cols, suites, results: res };
}
