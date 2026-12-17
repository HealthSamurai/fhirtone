// SQL store: SQLite file or Postgres, same tables. Uses Bun's built-in SQL client.
import { SQL } from "bun";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import type { PlannedTest, Result, RunInfo } from "../types";
import type { CellRecord, Counts, Store } from "./index";

const DDL = [
  `create table if not exists runs (id text primary key, status text, started_at text, finished_at text, info text not null)`,
  `create table if not exists plans (run_id text not null, suite text not null, tests text not null, primary key (run_id, suite))`,
  `create table if not exists cells (run_id text not null, suite text not null, server text not null,
     suite_sha text, suite_spec text, spec_version text, server_sha text, software text, software_version text, fhir_version text,
     started_at text, finished_at text, counts text, primary key (run_id, suite, server))`,
  `create index if not exists cells_pair on cells (suite, server, finished_at)`,
  `create table if not exists results (run_id text not null, suite text not null, server text not null, test text not null,
     status text not null, reason text, message text, anchors text, ms integer, line integer, exchanges text, steps text, primary key (run_id, suite, server, test))`,
  `create index if not exists results_test on results (suite, test, server)`,
];

export async function sqlStore(o: { sqlite?: string; postgres?: string }): Promise<Store> {
  const pg = !!o.postgres;
  if (!pg) mkdirSync(dirname(o.sqlite!), { recursive: true });
  const db = pg ? new SQL(o.postgres!) : new SQL({ adapter: "sqlite", filename: o.sqlite! });
  // one placeholder style in the code (?), $n for Postgres
  const q = (sql: string, p: unknown[] = [], ex: SQL = db): Promise<any[]> => { let i = 0; return ex.unsafe(pg ? sql.replace(/\?/g, () => "$" + ++i) : sql, p as any[]) as any; };
  if (!pg) { await q("pragma journal_mode=wal"); await q("pragma busy_timeout=5000"); }
  for (const d of DDL) await q(d);
  // columns added later; ignore "already exists"
  for (const c of ["line integer", "exchanges text", "steps text"]) await q(`alter table results add column ${c}`).catch(() => {});
  await q(`alter table cells add column suite_version text`).catch(() => {});

  const toCell = (r: any): CellRecord => ({
    runId: r.run_id, suite: r.suite, server: r.server, suiteVersion: r.suite_version ?? undefined, suiteSha: r.suite_sha ?? undefined, suiteSpec: r.suite_spec ?? undefined,
    specVersion: r.spec_version ?? undefined, serverSha: r.server_sha ?? undefined, software: r.software ?? undefined,
    softwareVersion: r.software_version ?? undefined, fhirVersion: r.fhir_version ?? undefined,
    startedAt: r.started_at, finishedAt: r.finished_at ?? undefined, counts: JSON.parse(r.counts ?? "{}"),
  });
  const toResult = (r: any): Result => ({
    suite: r.suite, server: r.server, test: r.test, status: r.status, anchors: JSON.parse(r.anchors ?? "[]"), ms: Number(r.ms ?? 0),
    ...(r.reason != null ? { reason: r.reason } : {}), ...(r.message != null ? { message: r.message } : {}),
    ...(r.line != null ? { line: Number(r.line) } : {}), ...(r.exchanges ? { exchanges: JSON.parse(r.exchanges) } : {}), ...(r.steps ? { steps: JSON.parse(r.steps) } : {}),
  });
  const countsByRun = async (ids?: string[]) => {
    const rows = await q(`select run_id, status, count(*) as n from results ${ids ? `where run_id in (${ids.map(() => "?").join(",")})` : ""} group by run_id, status`, ids ?? []);
    const m = new Map<string, Counts>();
    for (const r of rows) { const c = m.get(r.run_id) ?? {}; (c as any)[r.status] = Number(r.n); m.set(r.run_id, c); }
    return m;
  };

  return {
    name: pg ? "postgres" : `sqlite:${o.sqlite}`,
    async saveRun(info) {
      await q(`insert into runs (id, status, started_at, finished_at, info) values (?, ?, ?, ?, ?)
        on conflict (id) do update set status = excluded.status, finished_at = excluded.finished_at, info = excluded.info`,
        [info.runId, info.status ?? "done", info.startedAt, info.finishedAt ?? null, JSON.stringify(info)]);
    },
    async savePlan(id, plan) {
      await db.begin(async tx => {
        for (const [suite, tests] of Object.entries(plan))
          await q(`insert into plans (run_id, suite, tests) values (?, ?, ?) on conflict (run_id, suite) do update set tests = excluded.tests`, [id, suite, JSON.stringify(tests)], tx);
      });
    },
    async saveCell(c) {
      await q(`insert into cells (run_id, suite, server, suite_version, suite_sha, suite_spec, spec_version, server_sha, software, software_version, fhir_version, started_at, finished_at, counts)
        values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        on conflict (run_id, suite, server) do update set finished_at = excluded.finished_at, counts = excluded.counts,
          software = excluded.software, software_version = excluded.software_version, fhir_version = excluded.fhir_version`,
        [c.runId, c.suite, c.server, c.suiteVersion ?? null, c.suiteSha ?? null, c.suiteSpec ?? null, c.specVersion ?? null, c.serverSha ?? null, c.software ?? null,
         c.softwareVersion ?? null, c.fhirVersion ?? null, c.startedAt, c.finishedAt ?? null, JSON.stringify(c.counts)]);
    },
    async addResults(id, rs) {
      if (!rs.length) return;
      await db.begin(async tx => {
        for (const r of rs)
          await q(`insert into results (run_id, suite, server, test, status, reason, message, anchors, ms, line, exchanges, steps) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            on conflict (run_id, suite, server, test) do update set status = excluded.status, reason = excluded.reason, message = excluded.message, ms = excluded.ms, line = excluded.line, exchanges = excluded.exchanges, steps = excluded.steps`,
            [id, r.suite, r.server, r.test, r.status, r.reason ?? null, r.message ?? null, JSON.stringify(r.anchors ?? []), Math.round(r.ms ?? 0), r.line ?? null, r.exchanges?.length ? JSON.stringify(r.exchanges) : null, r.steps?.length ? JSON.stringify(r.steps) : null], tx);
      });
    },
    async listRuns() {
      const runs = await q(`select id, info from runs order by started_at desc`);
      const counts = await countsByRun();
      return runs.map(r => {
        const c = counts.get(r.id) ?? {};
        return { id: r.id, info: JSON.parse(r.info) as RunInfo, counts: c, done: Object.values(c).reduce((a, b) => a + (b ?? 0), 0) };
      });
    },
    async getRun(id) {
      const [run] = await q(`select info from runs where id = ?`, [id]);
      if (!run) return null;
      const plan: Record<string, PlannedTest[]> = {};
      for (const p of await q(`select suite, tests from plans where run_id = ?`, [id])) plan[p.suite] = JSON.parse(p.tests);
      return {
        info: JSON.parse(run.info), plan,
        results: (await q(`select * from results where run_id = ?`, [id])).map(toResult),
        cells: (await q(`select * from cells where run_id = ?`, [id])).map(toCell),
      };
    },
    async cells(f = {}) {
      const where: string[] = [], p: string[] = [];
      if (f.suite) { where.push("suite = ?"); p.push(f.suite); }
      if (f.server) { where.push("server = ?"); p.push(f.server); }
      return (await q(`select * from cells ${where.length ? "where " + where.join(" and ") : ""} order by coalesce(finished_at, started_at) desc`, p)).map(toCell);
    },
    async results(id, suite, server) {
      return (await q(`select * from results where run_id = ? and suite = ? and server = ?`, [id, suite, server])).map(toResult);
    },
    async close() { await db.close(); },
  };
}
