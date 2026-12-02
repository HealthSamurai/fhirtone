// File store: one folder per run. Plain files you can read, diff, commit or upload.
//   <dir>/<runId>/run.json        RunInfo
//   <dir>/<runId>/plan.json       planned tests per suite
//   <dir>/<runId>/cells.json      one record per server × suite, with versions
//   <dir>/<runId>/results.ndjson  one result per line
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Result, RunInfo } from "../types";
import { deriveCells, type CellRecord, type Counts, type Store } from "./index";

const readJson = (p: string, d: any = null) => { try { return JSON.parse(readFileSync(p, "utf8")); } catch { return d; } };
const readNd = (p: string): Result[] => {
  if (!existsSync(p)) return [];
  const out:Result[]=[];
  for (const line of readFileSync(p,'utf8').split('\n')) {
    if (!line.trim()) continue;
    try {const r=JSON.parse(line); if(r && typeof r.test==='string' && ['pass','fail','error','unsupported','skip'].includes(r.status)) out.push(r);}
    catch { /* A partial/corrupt record must not hide valid neighbouring lines. */ }
  }
  return out;
};

export function fileStore(dir: string): Store {
  const runDir = (id: string) => { const d = join(dir, id); mkdirSync(d, { recursive: true }); return d; };
  const ids = () => existsSync(dir) ? readdirSync(dir).filter(d => existsSync(join(dir, d, "run.json"))) : [];
  const cellsOf = (id: string): CellRecord[] => {
    const f = join(dir, id, "cells.json");
    if (existsSync(f)) return readJson(f, []);
    const info = readJson(join(dir, id, "run.json"));
    return info && info.status !== "running" ? deriveCells(info, readNd(join(dir, id, "results.ndjson"))) : [];
  };
  return {
    name: `files:${dir}`,
    async saveRun(info) { writeFileSync(join(runDir(info.runId), "run.json"), JSON.stringify(info, null, 2)); },
    async savePlan(id, plan) { writeFileSync(join(runDir(id), "plan.json"), JSON.stringify(plan, null, 2)); },
    async saveCell(c) {
      const f = join(runDir(c.runId), "cells.json");
      const cells: CellRecord[] = (readJson(f, []) as CellRecord[]).filter(x => !(x.suite === c.suite && x.server === c.server));
      writeFileSync(f, JSON.stringify([...cells, c], null, 2));
    },
    async addResults(id, rs) {
      const f = join(runDir(id), "results.ndjson");
      if (rs.length) appendFileSync(f, rs.map(r => JSON.stringify(r) + "\n").join(""));
      else if (!existsSync(f)) writeFileSync(f, "");
    },
    async listRuns() {
      return ids().map(id => {
        const info: RunInfo = readJson(join(dir, id, "run.json"), {});
        const results: Result[] = readNd(join(dir, id, "results.ndjson"));
        const counts: Counts = {};
        for (const r of results) counts[r.status] = (counts[r.status] ?? 0) + 1;
        return { id, info, counts, done: results.length };
      }).sort((a, b) => String(b.info.startedAt).localeCompare(String(a.info.startedAt)));
    },
    async getRun(id) {
      if (!existsSync(join(dir, id, "run.json"))) return null;
      return { info: readJson(join(dir, id, "run.json"), {}), plan: readJson(join(dir, id, "plan.json"), {}), results: readNd(join(dir, id, "results.ndjson")), cells: cellsOf(id) };
    },
    async cells(q = {}) {
      return ids().flatMap(cellsOf)
        .filter(c => (!q.suite || c.suite === q.suite) && (!q.server || c.server === q.server))
        .sort((a, b) => String(b.finishedAt ?? b.startedAt).localeCompare(String(a.finishedAt ?? a.startedAt)));
    },
    async results(id, suite, server) {
      return readNd(join(dir, id, "results.ndjson")).filter((r: Result) => r.suite === suite && r.server === server);
    },
  };
}
