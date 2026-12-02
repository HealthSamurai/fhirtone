#!/usr/bin/env bun
// fhirtone UI: start runs, watch them live, browse the matrix.
//   bun src/ui/server.ts [--config examples/run/fhirtone.config.ts] [--port 4790]
// Runs are ordinary `fhirtone run` processes; the UI only reads their files
// through the configured store; live progress comes from <out>/<runId>/events.ndjson.
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { PAGE } from "./page";
import { openStore, serverVersion, type CellRecord } from "../store";

const argv = process.argv.slice(2);
const flag = (n: string) => { const i = argv.indexOf(`--${n}`); return i < 0 ? undefined : argv[i + 1]; };
const ROOT = resolve(import.meta.dir, "../..");
const configPath = resolve(flag("config") ?? process.env.FHIRTONE_CONFIG ?? join(ROOT, "examples/run/fhirtone.config.ts"));
const baseDir = dirname(configPath);
const config = existsSync(configPath) ? (await import(configPath)).default : {};
const outDir = resolve(baseDir, config.out ?? ".fhirtone/reports");
const port = Number(flag("port") ?? process.env.PORT ?? 4790);
const CLI = join(ROOT, "src/cli.ts");

const readJson = (p: string, d: any = null) => { try { return JSON.parse(readFileSync(p, "utf8")); } catch { return d; } };
const safeId = (id: string) => /^[\w.-]+$/.test(id) ? id : null;
const json = (x: unknown, status = 200) => new Response(JSON.stringify(x), { status, headers: { "content-type": "application/json" } });
const store = await openStore(config.store, baseDir, outDir);

const live = new Map<string, ReturnType<typeof Bun.spawn>>();

// a "running" run whose process is gone and whose events stopped was killed
function statusOf(id: string, info: any) {
  if (info.status !== "running" || live.has(id)) return info.status ?? "done";
  const ev = join(outDir, id, "events.ndjson");
  const last = existsSync(ev) ? statSync(ev).mtimeMs : Date.parse(info.startedAt);
  return Date.now() - last > 120_000 ? "aborted" : "running";
}

async function listRuns() {
  return (await store.listRuns()).map(({ id, info, counts, done }) => ({
    id, startedAt: info.startedAt, finishedAt: info.finishedAt, status: statusOf(id, info), current: info.current,
    suites: (info.suites ?? []).map(s => s.id), servers: (info.servers ?? []).map(s => s.id), counts, done,
    total: (info.suites ?? []).reduce((a, s) => a + (s.tests ?? 0), 0) * (info.servers?.length ?? 0),
  }));
}

async function catalog() {
  const { readRegistry } = await import("../registry");
  const reg = config.registry ? await readRegistry(config.registry, baseDir, join(outDir, "..", "cache")).catch(e => ({ error: String(e.message), entries: [] as any[] })) : { entries: [] as any[] };
  const envUrl = (id: string) => process.env[id.toUpperCase().replace(/[^A-Z0-9]/g, "_") + "_URL"];
  return {
    registry: config.registry ?? null,
    store: store.name,
    error: (reg as any).error,
    suites: reg.entries.filter((e: any) => e.kind === "suite"),
    servers: reg.entries.filter((e: any) => e.kind === "server").map((e: any) => ({ ...e, url: envUrl(e.id) ?? null })),
  };
}

function startRun(body: { suites?: string[]; servers?: string[] }) {
  const runId = new Date().toISOString().replace(/[:.]/g, "-");
  const args = ["run", ...(body.suites ?? []), "--config", configPath, "--run-id", runId];
  if (body.servers?.length) args.push("--server", body.servers.join(","));
  const p = Bun.spawn([process.execPath, CLI, ...args], { cwd: baseDir, stdout: "ignore", stderr: "ignore", env: process.env });
  live.set(runId, p);
  p.exited.then(() => live.delete(runId));
  return runId;
}

async function runData(id: string) {
  const d = await store.getRun(id);
  if (!d) return null;
  return { ...d, results: d.results.map(({ exchanges, ...r }) => r), info: { ...d.info, status: statusOf(id, d.info) }, running: live.has(id) };
}

// Results across runs. `pick` = columns: "hapi" (latest of every suite) or "hapi@<runId>" (that run).
// The same server may appear twice with different runs to compare versions.
async function results(pick: string[]) {
  const all = await store.cells();
  const servers = [...new Set(all.map(c => c.server))].sort();
  const versions: Record<string, { runId: string; at: string; label: string; suites: string[] }[]> = {};
  for (const c of all) {
    const list = (versions[c.server] ??= []);
    let v = list.find(x => x.runId === c.runId);
    if (!v) list.push(v = { runId: c.runId, at: c.finishedAt ?? c.startedAt, label: serverVersion(c), suites: [] });
    v.suites.push(c.suite);
  }
  const cols = (pick.length ? pick : servers).map(p => {
    const [server, runId] = p.split("@");
    const cells: Record<string, CellRecord> = {};
    for (const c of all) if (c.server === server && (!runId || c.runId === runId) && !cells[c.suite]) cells[c.suite] = c; // newest first
    return { key: p, server, runId: runId ?? null, cells };
  }).filter(c => Object.keys(c.cells).length);
  // rows: per suite, the plan of the newest run among the chosen cells
  const suites: Record<string, { plan: any[]; source?: any; runId: string }> = {};
  const runs = new Map<string, Awaited<ReturnType<typeof store.getRun>>>();
  const getRun = async (id: string) => { if (!runs.has(id)) runs.set(id, await store.getRun(id)); return runs.get(id)!; };
  const res: any[] = [];
  for (const col of cols) for (const c of Object.values(col.cells)) {
    for (const { exchanges, ...r } of await store.results(c.runId, c.suite, c.server)) res.push({ ...r, col: col.key, calls: exchanges?.length ?? 0 });
    if (!suites[c.suite] || suites[c.suite].runId < c.runId) {
      const d = await getRun(c.runId);
      suites[c.suite] = { plan: d?.plan[c.suite] ?? [], source: d?.info.suites.find(s => s.id === c.suite)?.source, runId: c.runId };
    }
  }
  return { servers, versions, cols, suites, results: res };
}

// One test across the chosen columns: the test source and, per column, the result with its HTTP calls.
async function testDetail(suite: string, test: string, pick: string[]) {
  const r = await results(pick);
  const plan = r.suites[suite]?.plan.find((t: any) => t.id === test);
  const cols = [];
  for (const col of r.cols) {
    const cell = col.cells[suite];
    const res = cell ? (await store.results(cell.runId, suite, cell.server)).find(x => x.test === test) ?? null : null;
    cols.push({ key: col.key, server: col.server, runId: cell?.runId ?? null, cell: cell ?? null, result: res });
  }
  // source: the test file from the suite folder of the newest run that has it
  let source: { file: string; start: number; lines: string[] } | null = null;
  const runId = r.suites[suite]?.runId;
  const dir = runId ? (await store.getRun(runId))?.info.suites.find(s => s.id === suite)?.source.dir : undefined;
  if (dir && plan) {
    const g = [join(dir, "fhirtone/suites", suite, plan.file), join(dir, "suites", suite, plan.file), join(dir, plan.file)].find(existsSync) ?? "";
    if (existsSync(g)) source = { file: plan.file, start: 1, lines: readFileSync(g, "utf8").split("\n") };
  }
  const siblings = (r.suites[suite]?.plan ?? []).map((t: any) => t.id);
  return { suite, test, plan, source, cols, siblings, suiteInfo: r.suites[suite] ? { source: r.suites[suite].source } : null };
}

// Server-sent events: tail events.ndjson from a byte offset.
function stream(id: string, req: Request) {
  const file = join(outDir, id, "events.ndjson");
  let pos = 0, timer: Timer | undefined;
  const enc = new TextEncoder();
  return new Response(new ReadableStream({
    start(ctl) {
      const tick = async () => {
        try {
          if (existsSync(file)) {
            const buf = readFileSync(file);
            if (buf.length > pos) {
              const chunk = buf.subarray(pos).toString("utf8");
              const end = chunk.lastIndexOf("\n");
              if (end >= 0) {
                for (const l of chunk.slice(0, end).split("\n")) if (l) ctl.enqueue(enc.encode(`data: ${l}\n\n`));
                pos += Buffer.byteLength(chunk.slice(0, end + 1));
              }
            }
          }
          const info = await store.getRun(id).then(d => d?.info ?? {}).catch(() => ({})) as any;
          if (info.status && info.status !== "running" && !live.has(id)) { ctl.enqueue(enc.encode(`event: end\ndata: {}\n\n`)); clearInterval(timer); ctl.close(); return; }
          ctl.enqueue(enc.encode(`: ping\n\n`));
        } catch { clearInterval(timer); try { ctl.close(); } catch {} }
      };
      tick();
      timer = setInterval(tick, 250);
      req.signal.addEventListener("abort", () => clearInterval(timer));
    },
  }), { headers: { "content-type": "text/event-stream", "cache-control": "no-cache" } });
}

Bun.serve({
  port,
  idleTimeout: 0,
  async fetch(req) {
    const url = new URL(req.url);
    const p = url.pathname;
    if (p === "/" || p === "/results" || p === "/runs" || p === "/new" || p === "/test" || p.startsWith("/run/")) return new Response(PAGE, { headers: { "content-type": "text/html; charset=utf-8" } });
    if (p === "/app.js" || p === "/app.css") return new Response(Bun.file(join(import.meta.dir, p.slice(1))), { headers: { "content-type": p.endsWith(".js") ? "text/javascript" : "text/css", "cache-control": "no-cache" } });
    if (p === "/api/catalog") return json(await catalog());
    if (p === "/api/runs" && req.method === "GET") return json(await listRuns());
    if (p === "/api/results") return json(await results((url.searchParams.get("pick") ?? "").split(",").filter(Boolean)));
    if (p === "/api/test") return json(await testDetail(url.searchParams.get("suite") ?? "", url.searchParams.get("test") ?? "", (url.searchParams.get("pick") ?? "").split(",").filter(Boolean)));
    if (p === "/api/runs" && req.method === "POST") return json({ id: startRun(await req.json().catch(() => ({}))) });
    const m = p.match(/^\/api\/runs\/([^/]+)(\/events|\/stop)?$/);
    if (m) {
      const id = safeId(m[1]);
      if (!id) return json({ error: "bad id" }, 400);
      if (m[2] === "/events") return stream(id, req);
      if (m[2] === "/stop" && req.method === "POST") { live.get(id)?.kill(); return json({ ok: true }); }
      const d = await runData(id);
      return d ? json(d) : json({ error: "not found" }, 404);
    }
    return new Response("not found", { status: 404 });
  },
});
console.log(`fhirtone ui: http://localhost:${port}  (config ${configPath})`);
