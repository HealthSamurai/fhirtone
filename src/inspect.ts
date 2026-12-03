// Read-only views over stored runs for people and agents: `fhirtone runs`, `fhirtone results`, `fhirtone show`.
// Nothing here starts a server or writes the store. Each function returns plain JSON (the --json shape) and
// has a text renderer next to it.
import type { Exchange, Result, Status } from "./types";
import type { Counts, RunData, RunSummary, Store } from "./store";

export const STATUSES: Status[] = ["pass", "fail", "error", "unsupported", "skip"];

/** A request a caller can fix: unknown run, server, status or test. The CLI exits 2 on it. */
export class NotFound extends Error {}

const countLine = (c: Counts) => STATUSES.filter(s => c[s]).map(s => `${c[s]} ${s}`).join(", ") || "no results";
const indent = (t: string) => t.split("\n").map(l => "      " + l).join("\n");
const path = (url: string) => { try { const u = new URL(url); return u.pathname + u.search; } catch { return url; } };

export interface RunRow { id: string; status: string; startedAt: string; finishedAt?: string; suites: string[]; servers: string[]; counts: Counts; results: number; error?: string }

/** Saved runs, newest first. */
export async function listRuns(store: Store, limit = 20): Promise<RunRow[]> {
  return (await store.listRuns()).slice(0, limit).map((r: RunSummary) => ({
    id: r.id, status: r.info.status ?? "done", startedAt: r.info.startedAt, finishedAt: r.info.finishedAt,
    suites: (r.info.suites ?? []).map(s => s.id), servers: (r.info.servers ?? []).map(s => s.id),
    counts: r.counts, results: r.done, ...(r.info.error ? { error: r.info.error } : {}),
  }));
}
export const runsText = (rows: RunRow[]) => rows.length
  ? rows.map(r => `${r.id}  ${r.status.padEnd(7)} ${r.startedAt}  ${r.suites.join(",")} × ${r.servers.join(",")}  ${countLine(r.counts)}${r.error ? `\n    error: ${r.error}` : ""}`).join("\n")
  : "no runs in the store";

/**
 * A run by id; "latest" (or nothing) is the newest run that is not still running. The answer always
 * carries the real run id, so two commands never read different runs by accident.
 */
export async function pickRun(store: Store, id?: string): Promise<RunData & { id: string }> {
  if (!id || id === "latest") {
    const last = (await store.listRuns()).find(r => r.info.status !== "running");
    if (!last) throw new NotFound("no finished runs in the store");
    id = last.id;
  }
  const run = await store.getRun(id);
  if (!run) throw new NotFound(`run not found: ${id} (fhirtone runs lists them)`);
  return { ...run, id };
}

const known = (what: string, asked: string[] | undefined, have: string[]) => {
  const bad = (asked ?? []).filter(x => !have.includes(x));
  if (bad.length) throw new NotFound(`${what} not in this run: ${bad.join(", ")} (run has: ${have.join(", ") || "none"})`);
};

export interface ResultRow { suite: string; server: string; test: string; status: Status; title?: string; rule?: string; message?: string; reason?: string }
export interface ResultsView { run: string; status: string; startedAt: string; filter: { suite?: string[]; server?: string[]; status?: Status[] }; counts: Counts; results: ResultRow[] }

/** Results of one run, filtered by suite, server and status. An empty selection is a normal answer. */
export function selectResults(run: RunData & { id: string }, f: { suite?: string[]; server?: string[]; status?: string[] }): ResultsView {
  known("suite", f.suite, run.info.suites.map(s => s.id));
  known("server", f.server, run.info.servers.map(s => s.id));
  const bad = (f.status ?? []).filter(s => !STATUSES.includes(s as Status));
  if (bad.length) throw new NotFound(`unknown status: ${bad.join(", ")} (use ${STATUSES.join(", ")})`);
  const title = (r: Result) => run.plan[r.suite]?.find(t => t.id === r.test)?.title;
  const picked = run.results.filter(r => (!f.suite?.length || f.suite.includes(r.suite)) && (!f.server?.length || f.server.includes(r.server)) && (!f.status?.length || f.status.includes(r.status)));
  const counts: Counts = {};
  for (const r of picked) counts[r.status] = (counts[r.status] ?? 0) + 1;
  return {
    run: run.id, status: run.info.status ?? "done", startedAt: run.info.startedAt,
    filter: { ...(f.suite?.length ? { suite: f.suite } : {}), ...(f.server?.length ? { server: f.server } : {}), ...(f.status?.length ? { status: f.status as Status[] } : {}) },
    counts,
    results: picked.map(r => ({ suite: r.suite, server: r.server, test: r.test, status: r.status, title: title(r), rule: r.spec, message: r.message?.split("\n").filter(l => l.trim() && !/^\s+at /.test(l)).slice(0, 2).map(l => l.trim()).join(" · "), reason: r.reason })),
  };
}
export const resultsText = (v: ResultsView) => [
  `run ${v.run} (${v.status}, ${v.startedAt}) — ${v.results.length} result${v.results.length === 1 ? "" : "s"}: ${countLine(v.counts)}`,
  ...v.results.map(r => `${r.status.padEnd(11)} ${r.server.padEnd(10)} ${r.suite}#${r.test}${r.reason || r.message ? `  — ${r.reason ?? r.message}` : ""}`),
].join("\n");

export interface TestView {
  run: string; suite: string; suiteVersion?: string; server: string; serverVersion?: string; test: string; title?: string;
  status: Status; message?: string; reason?: string; rule?: string; anchors: string[]; ms: number;
  exchanges: (Pick<Exchange, "method" | "url" | "status" | "ms" | "note" | "error"> & Partial<Pick<Exchange, "reqHeaders" | "reqBody" | "resHeaders" | "resBody">>)[];
}

/** One test on one server: status, why, the rule, versions and its HTTP calls (bodies only with `bodies`). */
export function testDetail(run: RunData & { id: string }, q: { suite: string; test: string; server: string; bodies?: boolean }): TestView {
  known("suite", [q.suite], run.info.suites.map(s => s.id));
  known("server", [q.server], run.info.servers.map(s => s.id));
  const r = run.results.find(x => x.suite === q.suite && x.server === q.server && x.test === q.test);
  if (!r) {
    const ids = [...new Set(run.results.filter(x => x.suite === q.suite).map(x => x.test))];
    throw new NotFound(`no result for ${q.suite}#${q.test} on ${q.server} in run ${run.id} (tests: ${ids.slice(0, 12).join(", ")}${ids.length > 12 ? ", …" : ""})`);
  }
  const cell = run.cells.find(c => c.suite === q.suite && c.server === q.server);
  const sv = run.info.servers.find(s => s.id === q.server)?.software;
  return {
    run: run.id, suite: q.suite, suiteVersion: cell?.suiteVersion ?? run.info.suites.find(s => s.id === q.suite)?.version,
    server: q.server, serverVersion: [cell?.software ?? sv?.name, cell?.softwareVersion ?? sv?.version].filter(Boolean).join(" ") || undefined,
    test: r.test, title: run.plan[q.suite]?.find(t => t.id === r.test)?.title,
    status: r.status, message: r.message, reason: r.reason, rule: r.spec, anchors: r.anchors ?? [], ms: r.ms,
    exchanges: (r.exchanges ?? []).map(e => ({
      method: e.method, url: e.url, status: e.status, ms: e.ms, ...(e.note ? { note: e.note } : {}), ...(e.error ? { error: e.error } : {}),
      ...(q.bodies ? { reqHeaders: e.reqHeaders, reqBody: e.reqBody, resHeaders: e.resHeaders, resBody: e.resBody } : {}),
    })),
  };
}
export const testText = (v: TestView) => [
  `${v.suite}#${v.test}${v.title ? `  ${v.title}` : ""}`,
  `status:  ${v.status}`,
  ...(v.reason ? [`reason:  ${v.reason}`] : []),
  ...(v.message ? [`message: ${v.message.split("\n").filter(l => !/^\s+at /.test(l)).join("\n         ")}`] : []),
  ...(v.rule ? [`rule:    ${v.rule}`] : []),
  `suite:   ${v.suite}${v.suiteVersion ? ` v${v.suiteVersion}` : ""}`,
  `server:  ${v.server}${v.serverVersion ? ` (${v.serverVersion})` : ""}`,
  `run:     ${v.run}`,
  `http:    ${v.exchanges.length ? "" : "none (the test made no requests)"}`,
  ...v.exchanges.flatMap(e => [
    `  ${e.method} ${path(e.url)} → ${e.status ?? e.error ?? "no response"}${e.note ? `  (${e.note})` : ""}`,
    ...(e.reqBody ? [`    request body:\n${indent(e.reqBody)}`] : []),
    ...(e.resBody ? [`    response body:\n${indent(e.resBody)}`] : []),
  ]),
].join("\n");

/**
 * The same test on the same server in the newest finished run before `run` that has a result for it.
 * Only what was recorded is compared: status, versions, message/reason and the HTTP lines — no old assertions are
 * reconstructed. `null` = no earlier record.
 */
export async function previousDetail(store: Store, run: RunData & { id: string }, q: { suite: string; test: string; server: string }): Promise<TestView | null> {
  const runs = await store.listRuns();
  const at = runs.findIndex(r => r.id === run.id);
  const startedAt = String(run.info.startedAt);
  for (const r of runs.slice(at + 1)) {
    if (r.info.status === "running" || String(r.info.startedAt) > startedAt) continue;
    const data = await store.getRun(r.id);
    if (!data?.results.some(x => x.suite === q.suite && x.server === q.server && x.test === q.test)) continue;
    return testDetail({ ...data, id: r.id }, q);
  }
  return null;
}

const httpLine = (e: TestView["exchanges"][number]) => `${e.method} ${path(e.url)} → ${e.status ?? e.error ?? "no response"}`;
const firstLine = (v: TestView) => (v.reason ?? v.message?.split("\n").filter(l => l.trim() && !/^\s+at /.test(l)).slice(0, 2).map(l => l.trim()).join(" · ")) || "—";

/** Two records of one test side by side: what changed and what stayed. */
export function compareText(now: TestView, prev: TestView | null): string {
  if (!prev) return `previous: no earlier finished run has ${now.suite}#${now.test} on ${now.server}`;
  const row = (k: string, a: string, b: string) => `  ${k.padEnd(8)} ${a === b ? `${a}  (same)` : `${b}  →  ${a}`}`;
  // HTTP lines with ids/hosts as recorded; the same request in both runs usually has different generated ids
  const http = (v: TestView) => v.exchanges.map(httpLine).map(l => l.replace(/\/[0-9a-f-]{8,}(?=[/?\s]|$)/gi, "/<id>"));
  const a = http(now), b = http(prev);
  return [`previous: run ${prev.run}   (changed fields read: before  →  now)`,
    row("status", now.status, prev.status),
    row("suite", `v${now.suiteVersion ?? "?"}`, `v${prev.suiteVersion ?? "?"}`),
    row("server", now.serverVersion ?? "?", prev.serverVersion ?? "?"),
    row("why", firstLine(now), firstLine(prev)),
    `  http     ${a.join(" | ") === b.join(" | ") ? `same ${a.length} request${a.length === 1 ? "" : "s"}` : "changed"} (method, path, status only; ids masked; bodies and headers not compared)`,
    ...(a.join(" | ") === b.join(" | ") ? [] : [...b.map(l => `    before  ${l}`), ...(a.length ? a.map(l => `    now     ${l}`) : ["    now     none (the test made no requests)"])]),
  ].join("\n");
}