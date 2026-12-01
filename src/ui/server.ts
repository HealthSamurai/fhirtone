#!/usr/bin/env bun
// fhirtone UI: start runs, watch them live, browse the matrix.
//   bun src/ui/server.ts [--config examples/run/fhirtone.config.ts] [--port 4790]
// Runs are ordinary `fhirtone run` processes; the UI only reads their files
// (run.json, plan.json, results.ndjson, events.ndjson) from the reports folder.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { PAGE } from "./page";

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
const readNd = (p: string) => { try { return readFileSync(p, "utf8").split("\n").filter(Boolean).map(l => JSON.parse(l)); } catch { return []; } };
const safeId = (id: string) => /^[\w.-]+$/.test(id) ? id : null;
const json = (x: unknown, status = 200) => new Response(JSON.stringify(x), { status, headers: { "content-type": "application/json" } });

const live = new Map<string, ReturnType<typeof Bun.spawn>>();

function listRuns() {
  if (!existsSync(outDir)) return [];
  return readdirSync(outDir).filter(d => existsSync(join(outDir, d, "run.json"))).map(d => {
    const info = readJson(join(outDir, d, "run.json"), {});
    const results = readNd(join(outDir, d, "results.ndjson"));
    const c: Record<string, number> = {};
    for (const r of results) c[r.status] = (c[r.status] ?? 0) + 1;
    const total = (info.suites ?? []).reduce((a: number, s: any) => a + (s.tests ?? 0), 0) * (info.servers?.length ?? 0);
    // a "running" run whose process is gone was killed
    const status = info.status === "running" && !live.has(d) && Date.now() - statSync(join(outDir, d, "run.json")).mtimeMs > 120_000 ? "aborted" : info.status ?? "done";
    return { id: d, startedAt: info.startedAt, finishedAt: info.finishedAt, status, current: info.current,
      suites: (info.suites ?? []).map((s: any) => s.id), servers: (info.servers ?? []).map((s: any) => s.id), counts: c, done: results.length, total };
  }).sort((a, b) => String(b.startedAt).localeCompare(String(a.startedAt)));
}

async function catalog() {
  const { readRegistry } = await import("../registry");
  const reg = config.registry ? await readRegistry(config.registry, baseDir, join(outDir, "..", "cache")).catch(e => ({ error: String(e.message), entries: [] as any[] })) : { entries: [] as any[] };
  const envUrl = (id: string) => process.env[id.toUpperCase().replace(/[^A-Z0-9]/g, "_") + "_URL"];
  return {
    registry: config.registry ?? null,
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

function runData(id: string) {
  const d = join(outDir, id);
  if (!existsSync(join(d, "run.json"))) return null;
  return { info: readJson(join(d, "run.json"), {}), plan: readJson(join(d, "plan.json"), {}), results: readNd(join(d, "results.ndjson")), running: live.has(id) };
}

// Server-sent events: tail events.ndjson from a byte offset.
function stream(id: string, req: Request) {
  const file = join(outDir, id, "events.ndjson");
  let pos = 0, timer: Timer | undefined;
  const enc = new TextEncoder();
  return new Response(new ReadableStream({
    start(ctl) {
      const tick = () => {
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
          const info = readJson(join(outDir, id, "run.json"), {});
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
    if (p === "/" || p.startsWith("/run/")) return new Response(PAGE, { headers: { "content-type": "text/html; charset=utf-8" } });
    if (p === "/api/catalog") return json(await catalog());
    if (p === "/api/runs" && req.method === "GET") return json(listRuns());
    if (p === "/api/runs" && req.method === "POST") return json({ id: startRun(await req.json().catch(() => ({}))) });
    const m = p.match(/^\/api\/runs\/([^/]+)(\/events|\/stop)?$/);
    if (m) {
      const id = safeId(m[1]);
      if (!id) return json({ error: "bad id" }, 400);
      if (m[2] === "/events") return stream(id, req);
      if (m[2] === "/stop" && req.method === "POST") { live.get(id)?.kill(); return json({ ok: true }); }
      const d = runData(id);
      return d ? json(d) : json({ error: "not found" }, 404);
    }
    return new Response("not found", { status: 404 });
  },
});
console.log(`fhirtone ui: http://localhost:${port}  (config ${configPath})`);
