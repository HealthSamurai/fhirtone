#!/usr/bin/env bun
// fhirtone UI: start runs, watch them live, browse the matrix.
//   bun src/ui/server.ts [--config examples/run/fhirtone.config.ts] [--port 4790]
// Runs are ordinary `fhirtone run` processes; the UI only reads their files
// through the configured store; live progress comes from <out>/<runId>/events.ndjson.
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { reportJson } from "./privacy";
import { PAGE } from "./page";
import { serverCard } from "./server-card";
import { project } from "./project";
import { openStore } from "../store";

const argv = process.argv.slice(2);
const flag = (n: string) => { const i = argv.indexOf(`--${n}`); return i < 0 ? undefined : argv[i + 1]; };
const ROOT = resolve(import.meta.dir, "../..");
const configPath = resolve(flag("config") ?? process.env.FHIRTONE_CONFIG ?? "fhirtone.config.ts");
const baseDir = dirname(configPath);
const config = existsSync(configPath) ? (await import(configPath)).default : {};
const outDir = resolve(baseDir, config.out ?? ".fhirtone/reports");
const port = Number(flag("port") ?? process.env.PORT ?? 4790);
const host = flag("host") ?? "127.0.0.1";
if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error("Invalid --port");
const CLI = join(ROOT, "src/cli.ts");

const readJson = (p: string, d: any = null) => { try { return JSON.parse(readFileSync(p, "utf8")); } catch { return d; } };
const safeId = (id: string) => /^[\w.-]+$/.test(id) ? id : null;
const json = (x: unknown, status = 200) => new Response(reportJson(x), { status, headers: { "content-type": "application/json" } });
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

const results = (pick: string[]) => project(store, pick);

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
  if (dir && plan && resolve(dir) === resolve(baseDir) && /^[\w.-]+$/.test(suite) && !suite.startsWith(".") && /^[\w./-]+$/.test(plan.file) && !plan.file.split("/").includes("..")) {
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
                for (const l of chunk.slice(0, end).split("\n")) if (l) { try { ctl.enqueue(enc.encode(`data: ${reportJson(JSON.parse(l))}\n\n`)); } catch { /* Ignore incomplete event */ } }
                pos += Buffer.byteLength(chunk.slice(0, end + 1));
              }
            }
          }
          const info = await store.getRun(id).then(d => d?.info ?? {}).catch(() => ({})) as any;
          if (info.status && statusOf(id,info) !== "running" && !live.has(id)) { ctl.enqueue(enc.encode(`event: end\ndata: {}\n\n`)); clearInterval(timer); ctl.close(); return; }
          ctl.enqueue(enc.encode(`: ping\n\n`));
        } catch { clearInterval(timer); try { ctl.close(); } catch {} }
      };
      tick();
      timer = setInterval(tick, 250);
      req.signal.addEventListener("abort", () => clearInterval(timer));
    },
  }), { headers: { "content-type": "text/event-stream", "cache-control": "no-cache" } });
}

const notFound=() => new Response(PAGE.replace("<main></main>",'<main><h1>Page not found</h1><a href="/results">View report</a></main>').replace(/<script[^>]*><\/script>/g,""), {status:404,headers:{"content-type":"text/html; charset=utf-8"}});

const ui = Bun.serve({
  port, hostname:host,
  error(){ return json({error:"Unable to read report"},500); },
  idleTimeout: 0,
  async fetch(req) {
    const url = new URL(req.url);
    const p = url.pathname;
    if (argv.includes('--log-requests')) console.info(req.method, p);
    if (!['GET','POST'].includes(req.method)) return json({error:'Method not allowed'},405);
    if(req.method==='POST' && (req.headers.get('origin') && req.headers.get('origin')!==url.origin || !/^application\/json\b/i.test(req.headers.get('content-type')||''))) return json({error:'Expected same-origin JSON'},403);
    const resource = p.match(/^\/(run|server)\/([^/]+)$/);
    if (resource && req.method==='GET') {
      const id=decodeURIComponent(resource[2]);
      const found = resource[1]==='run' ? safeId(id) && (live.has(id) || await store.getRun(id)) : (await store.cells({server:id})).length;
      if(!found)return notFound();
    }
    if (p === "/" || p === "/results" || p === "/runs" || p === "/new" || p === "/test" || resource) return new Response(PAGE, { headers: { "content-type": "text/html; charset=utf-8" } });
    if (["/app.js", "/shared.js", "/spec.js", "/app.css"].includes(p)) return new Response(Bun.file(join(import.meta.dir, p.slice(1))), { headers: { "content-type": p.endsWith(".js") ? "text/javascript" : "text/css", "cache-control": "no-cache" } });
    if (p.startsWith("/api/server/")) { const d = await serverCard(store, decodeURIComponent(p.slice(12))); return d ? json(d) : json({error:"Server not found"},404); }
    if (p === "/api/catalog") return json(await catalog());
    if (p === "/api/runs" && req.method === "GET") return json(await listRuns());
    if (p === "/api/results") return json(await results((url.searchParams.get("pick") ?? "").split(",").filter(Boolean)));
    if (p === "/api/test") { const d=await testDetail(url.searchParams.get("suite") ?? "", url.searchParams.get("test") ?? "", (url.searchParams.get("pick") ?? "").split(",").filter(Boolean));return d.plan || d.cols.some(c=>c.result) ? json(d) : json({error:"Test not found"},404); }
    if (p === "/api/runs" && req.method === "POST") {
      const body=await req.json().catch(()=>null) as {suites?:string[];servers?:string[]}|null;
      if(!body || ![body.suites,body.servers].every(list=>Array.isArray(list)&&list.length&&list.every(id=>typeof id==='string'&&/^[a-zA-Z0-9_][\w.-]*$/.test(id)))) return json({error:'Select at least one valid suite and server'},400);
      return json({id:startRun(body)});
    }
    const m = p.match(/^\/api\/runs\/([^/]+)(\/events|\/stop)?$/);
    if (m) {
      const id = safeId(m[1]);
      if (!id) return json({ error: "bad id" }, 400);
      if (m[2] === "/events") return (live.has(id) || await store.getRun(id)) ? stream(id, req) : json({error:"Run not found"},404);
      if (m[2] === "/stop" && req.method === "POST") { live.get(id)?.kill(); return json({ ok: true }); }
      const d = await runData(id);
      return d ? json(d) : json({ error: "not found" }, 404);
    }
    return p.startsWith("/api/") ? json({error:"Not found"},404) : notFound();
  },
});
console.log(`fhirtone ui: ${ui.url.origin}  (config ${configPath})`);
