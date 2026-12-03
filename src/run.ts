// The runner: sources → suites × servers → framework.run per cell. Run, plan, cells and results go to a Store;
// live progress (events.ndjson), scratch (work/) and matrix.html stay in <outDir>/<runId>/.
import { VERSION } from "./version";
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { makeHttp } from "./http";
import { parseCaps, readCaps } from "./caps";
import { withClassServer } from "./class-server";
import { carryFields } from "./server";
import { discover, findSuite, noSuiteError, npmSuiteSources, resolveSource } from "./sources";
import { renderMatrix } from "./report";
import { bunFramework } from "./frameworks/bun";
import { load as loadUnits, nativeFramework } from "./frameworks/native";
import { FHIRServer } from "./server";
import { openStore, type CellRecord, type Store } from "./store";
import type { Capabilities, Framework, PlannedTest, Result, RunInfo, SourceInfo } from "./types";

const frameworks: Record<string, Framework> = { bun: bunFramework, native: nativeFramework };

export interface RunOpts {
  sources: string[];
  baseDir: string;
  outDir: string;
  suites?: string[];
  servers?: string[];
  log?: (m: string) => void;
  /** fixed run id (a UI that started the run knows where to look); default = timestamp */
  runId?: string;
  /** where results go; default = files in outDir */
  store?: Store;
}

export async function run(o: RunOpts) {
  const log = o.log ?? ((m: string) => console.error(m));
  const runId = o.runId ?? `${new Date().toISOString().replace(/[:.]/g, "-")}-${crypto.randomUUID().slice(0, 8)}`;
  if (!runId || /[/\\\0]/.test(runId) || runId === "." || runId === "..") throw new Error("run id must be a single directory name");
  const dir = join(o.outDir, runId);
  mkdirSync(o.outDir, { recursive: true });
  try { mkdirSync(dir); }
  catch (e) {
    if ((e as NodeJS.ErrnoException).code === "EEXIST") throw new Error(`run directory already exists: ${dir}`);
    throw e;
  }
  const info: RunInfo = { runId, status: "running", startedAt: new Date().toISOString(), fhirtone: VERSION, suites: [], servers: [] };
  // Live progress for UIs: run.json is rewritten on every step, events.ndjson gets one line per event.
  const eventsFile = join(dir, "events.ndjson");
  writeFileSync(eventsFile, "");
  const event = (e: Record<string, unknown>) => appendFileSync(eventsFile, JSON.stringify({ t: Date.now(), ...e }) + "\n");
  const store = o.store ?? await openStore("files", o.baseDir, o.outDir);
  const save = () => store.saveRun(info);
  const log0 = log;
  const logE = (m: string) => { log0(m); event({ type: "log", msg: m }); };
  await save();
  try {
    return await runInner();
  } catch (e) {
    info.status = "failed"; info.error = (e as Error).message; info.finishedAt = new Date().toISOString(); await save().catch(() => {});
    event({ type: "log", msg: `run failed: ${info.error}` }); // artifacts only; the caller prints the error once
    throw e;
  }

  async function runInner() {
  const log = logE;

  const urls = new Map<string, string>();
  const sources: SourceInfo[] = [];
  for (const s of [...new Set(o.sources)]) sources.push(  // several registry entries may live in one repo
    await resolveSource(s, o.baseDir, join(o.outDir, "..", "cache")));
  const npm = npmSuiteSources(o.baseDir);
  sources.push(...npm.sources);
  const { suites: allSuites, servers: allServers } = await discover(sources, server => ({
    dir: server.dir, runId, log: m => log(`[${server.id}] ${m}`),
    http: () => { if (!urls.has(server.id)) throw new Error(`${server.id}: http() before start`); return makeHttp(urls.get(server.id)!, server.def.headers); },
  }));
  // "fhir-r4#crud/read,crud/vread" → suite fhir-r4, only those tests; "fhir-r4#search" → one case (docs/design.md §18)
  const only = new Map<string, string[]>();
  for (const s of o.suites ?? []) { const [id, tests] = s.split("#"); if (tests) only.set(id, [...(only.get(id) ?? []), ...tests.split(",")]); }
  for (const name of (o.suites ?? []).map(s => s.split("#")[0])) if (!findSuite(allSuites, name)) throw noSuiteError(name, allSuites, npm.missing);
  const ids = new Map<string, string>();  // what the user typed → suite id ("@fhirtone/smoke" → "smoke")
  for (const s of o.suites ?? []) { const name = s.split("#")[0]; ids.set(name, findSuite(allSuites, name)!.id); }
  for (const [name, id] of ids) if (name !== id && only.has(name)) { only.set(id, [...(only.get(id) ?? []), ...only.get(name)!]); only.delete(name); }
  const wanted = [...new Set(ids.values())];
  const suites = allSuites.filter(s => !wanted.length || wanted.includes(s.id)).map(s => only.has(s.id) ? { ...s, only: only.get(s.id) } : s);
  for (const s of suites) if (s.only && s.framework !== "native") throw new Error(`suite ${s.id}: "#test" works only for native suites`);
  const servers = allServers.filter(s => !o.servers?.length || o.servers.includes(s.id));
  for (const id of o.servers ?? []) if (!servers.some(s => s.id === id)) throw new Error(`no server "${id}" in the sources`);
  if (!suites.length || !servers.length) throw new Error(`cannot run: no ${suites.length ? "servers" : "suites"} in the sources`);
  info.current = "planning"; await save();
  log(`suites: ${suites.map(s => s.id).join(", ") || "none"} · servers: ${servers.map(s => s.id).join(", ") || "none"}`);

  // 1. plan — collect tests without any server
  const plans: Record<string, PlannedTest[]> = {};
  for (const s of suites) {
    const fw = frameworks[s.framework];
    if (!fw) throw new Error(`suite ${s.id}: unknown framework "${s.framework}"`);
    plans[s.id] = await fw.plan(s, join(dir, "work", "plan", s.id));
    for (const o of s.only ?? []) if (!plans[s.id].some(t => t.id === o || t.id.startsWith(o + ".") || t.id.startsWith(o + "/"))) throw new Error(`suite ${s.id}: no test "${o}"`);
    const titles = s.framework === "native" && s.cases ? new Map((await loadUnits(s)).map(u => [u.case, u.def.title])) : undefined;
    const caseList = s.cases?.map(c => ({ id: c, title: titles?.get(c) ?? c, tests: plans[s.id].filter(t => t.case === c).length }));
    info.suites.push({ id: s.id, title: s.title, version: s.version, description: s.description, framework: s.framework, source: s.source, spec: s.spec, tests: plans[s.id].length, ...(caseList ? { cases: caseList } : {}) });
    log(`plan ${s.id}: ${plans[s.id].length} tests`);
  }
  await store.savePlan(runId, plans);
  for (const sv of servers) info.servers.push({ id: sv.id, title: sv.def.title, source: sv.source });
  await save();

  const results: Result[] = [];
  let batch: Result[] = [];
  const emit = (r: Result) => { results.push(r); batch.push(r); };
  const flush = async () => { const b = batch; batch = []; await store.addResults(runId, b); };
  await flush();

  // 2. servers — start (or take <ID>_URL), read CapabilityStatement, run every suite, stop what we started
  for (const server of servers) {
    const entry = info.servers.find(e => e.id === server.id)!;
    info.current = `${server.id}: starting`; await save();
    const errorAll = (why: string) => {
      entry.error = why;
      for (const s of suites) for (const t of plans[s.id]) emit({ suite: s.id, server: server.id, test: t.id, status: "error", reason: why, anchors: t.anchors, ms: 0 });
    };
    const cellOf = (suite: (typeof suites)[number], startedAt: string): CellRecord => ({
      runId, suite: suite.id, server: server.id, suiteVersion: suite.version, suiteSha: suite.source.sha, suiteSpec: suite.source.spec, specVersion: suite.spec?.version,
      serverSha: server.source.sha, software: entry.software?.name, softwareVersion: entry.software?.version, fhirVersion: entry.fhirVersion,
      startedAt, counts: {},
    });
    const envKey = server.id.toUpperCase().replace(/[^A-Z0-9]/g, "_") + "_URL";
    let started = false;
    const savedCells = new Set<string>();
    try {
      if (server.inst) {
        // Class server (docs/server.md): start({port, runId, dir, log})? → ready() → version(), caps from capabilities().
        const inst = server.inst;
        await withClassServer(inst, server.dir, runId, log, async statement => {
          const caps = parseCaps(statement);
          const v = await inst.version();
          entry.software = { name: v.name, version: v.version };
          entry.fhirVersion = caps.fhirVersion ?? "";
          const baseUrl = "base" in inst && typeof inst.base === "string" ? inst.base : "";
          entry.baseUrl = baseUrl;
          await save();
          log(`[${server.id}] ${baseUrl} · ${v.name} ${v.version} · FHIR ${entry.fhirVersion}`);
          await runSuites(baseUrl, caps, carryFields(inst), inst);
        });
        continue;
      }
      let baseUrl = process.env[envKey];
      if (!baseUrl) {
        if (!server.def.start) throw new Error(`no ${envKey} and the server has no start()`);
        log(`[${server.id}] starting…`);
        started = true;
        baseUrl = (await server.def.start()).baseUrl;
      }
      urls.set(server.id, baseUrl);
      entry.baseUrl = baseUrl;
      await server.def.login?.(baseUrl);
      const caps = await readCaps(makeHttp(baseUrl, server.def.headers));
      entry.software = caps.software;
      entry.fhirVersion = caps.fhirVersion ?? server.def.fhirVersion;
      await save();
      log(`[${server.id}] ${baseUrl} · ${caps.software?.name ?? "?"} ${caps.software?.version ?? ""} · FHIR ${entry.fhirVersion}`);
      // native suites need a FHIRServer: wrap the legacy server's client
      const h = makeHttp(baseUrl, server.def.headers);
      const legacy = new (class extends FHIRServer { fetch(i: RequestInfo | URL, init?: RequestInit) { return h.fetch(i, init); } })();
      legacy.id = server.id;
      const reset = server.def.admin?.reset;
      if (reset) legacy.truncate = async () => { await reset(); };
      await runSuites(baseUrl, caps, undefined, legacy);
    } catch (e) {
      errorAll((e as Error).message);
      await flush();
      // servers that never came up still get cells, so "latest per server" shows the error
      for (const suite of suites) if (!savedCells.has(suite.id)) {
        const cell = cellOf(suite, new Date().toISOString());
        cell.counts = { error: results.filter(r => r.server === server.id && r.suite === suite.id && r.status === "error").length };
        cell.finishedAt = cell.startedAt;
        await store.saveCell(cell);
      }
    } finally {
      const stop = server.def.stop;
      if (started && stop && !process.env.FHIRTONE_KEEP) {
        info.current = `${server.id}: stopping`; await save();
        try { await stop(); } catch (e) { log(`[${server.id}] stop failed: ${(e as Error).message}`); }
      }
    }

    async function runSuites(baseUrl: string, caps: Capabilities, fields?: Record<string, unknown>, inst?: FHIRServer) {
      for (const suite of suites) {
        const t0 = Date.now();
        const cell = cellOf(suite, new Date().toISOString());
        info.current = `${server.id}: ${suite.id}`; await save();
        event({ type: "cell", server: server.id, suite: suite.id, state: "running" });
        let rs: Result[] = [];
        try {
          rs = await frameworks[suite.framework].run({
            suite, runId, workDir: join(dir, "work", server.id, suite.id),
            server: { id: server.id, dir: server.dir, baseUrl, caps, fhirVersion: entry.fhirVersion!, fields }, inst, log: (m: string) => log(`[${server.id}] ${suite.id}: ${m}`),
            onTest: t => event({ type: "test", server: server.id, suite: suite.id, ...t }),
          });
        } catch (e) { log(`[${server.id}] ${suite.id}: ${(e as Error).message}`); rs = plans[suite.id].map(t => ({ suite: suite.id, server: server.id, test: t.id, status: "error" as const, reason: (e as Error).message, anchors: t.anchors, ms: 0 })); }
        // every planned test ends with exactly one result; missing ones are errors, never silence
        const got = new Map(rs.map(r => [r.test, r]));
        // A failing beforeAll/afterAll shows up as one "<group> > (unnamed)" failure instead of the group's tests:
        // its tests get that failure, with the hook's message and HTTP calls, as an error.
        const hooks = rs.filter(r => r.test.endsWith(" > (unnamed)") && r.status === "fail");
        const hookFor = (id: string) => hooks.filter(h => id.startsWith(h.test.slice(0, -"(unnamed)".length))).sort((a, b) => b.test.length - a.test.length)[0];
        for (const t of plans[suite.id]) {
          const h = got.has(t.id) ? undefined : hookFor(t.id);
          emit(got.get(t.id) ?? (h
            ? { ...h, test: t.id, status: "error", reason: "setup (beforeAll) failed", anchors: t.anchors, line: t.line, ms: 0 }
            : { suite: suite.id, server: server.id, test: t.id, status: "error", reason: "no result reported", anchors: t.anchors, ms: 0 }));
        }
        for (const r of rs) if (!plans[suite.id].some(t => t.id === r.test) && !hooks.includes(r)) emit(r); // tests that appear only at run time
        const mine = results.filter(r => r.suite === suite.id && r.server === server.id);
        const c = (s: string) => mine.filter(r => r.status === s).length;
        await flush();
        for (const st of ["pass", "fail", "unsupported", "skip", "error"] as const) if (c(st)) cell.counts[st] = c(st);
        cell.finishedAt = new Date().toISOString();
        await store.saveCell(cell); savedCells.add(suite.id);
        event({ type: "cell", server: server.id, suite: suite.id, state: "done" });
        log(`[${server.id}] ${suite.id}: ${c("pass")} pass, ${c("fail")} fail, ${c("unsupported")} unsupported, ${c("skip")} skip, ${c("error")} error (${Date.now() - t0} ms)`);
      }
    }
  }

  info.finishedAt = new Date().toISOString();
  info.status = "done"; info.current = undefined;
  writeFileSync(join(dir, "matrix.html"), renderMatrix(info, plans, results));
  await save();
  event({ type: "done" });
  return { dir, info, results };
  }
}
