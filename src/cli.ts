#!/usr/bin/env bun
// fhirtone run [suite…] [--server a,b] [--config fhirtone.config.ts] [--out .fhirtone/reports]
//
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { registerSdk } from "./sdk-module";

registerSdk(); // "fhirtone" in suites and servers = this SDK, even before node_modules/fhirtone exists

// A user error (no suite, a name defined twice, a bad flag) prints its message, not a stack of the bundle.
// FHIRTONE_DEBUG=1 shows the stack.
const fatal = (e: unknown) => {
  console.error(`fhirtone: ${e instanceof Error ? e.message : String(e)}`);
  if (process.env.FHIRTONE_DEBUG && e instanceof Error) console.error(e.stack);
  process.exit(1);
};
process.on("uncaughtException", fatal);
process.on("unhandledRejection", fatal);

const args = process.argv.slice(2);
const cmd = args.shift();
const flag = (n: string) => {
  const i = args.indexOf(`--${n}`);
  if (i < 0) return undefined;
  const value = args[i + 1];
  if (!value?.trim() || value.startsWith("--")) throw new Error(`--${n} requires a value`);
  args.splice(i, 2);
  return value;
};

if (cmd === "--version" || cmd === "-v" || cmd === "version") {
  console.log((await import("./version")).VERSION);
  process.exit(0);
}
if (cmd === "docs") {
  const { DOCS, docsIndex } = await import("./docs");
  const topic = args[0];
  if (!topic) { console.log(docsIndex()); process.exit(0); }
  if (!DOCS[topic]) { console.error(`fhirtone: no docs topic "${topic}"\n${docsIndex()}`); process.exit(2); }
  console.log(DOCS[topic].text);
  process.exit(0);
}
if (cmd === "init") {
  const INIT_HELP = `fhirtone init [dir] [--from <source>…]
  new test project in dir (default: the current folder): fhirtone.config.ts with the suites and servers of
  . and the fhirtone repo (--from replaces the repo with other sources: a git url or a path), .gitignore, README.md`;
  if (args.includes("--help") || args.includes("-h")) { console.log(INIT_HELP); process.exit(0); }
  const { initProject } = await import("./new");
  const from: string[] = [];
  for (let i; (i = args.indexOf("--from")) >= 0;) { const v = args[i + 1]; if (!v || v.startsWith("--")) { console.error("--from requires a value"); process.exit(1); } from.push(v); args.splice(i, 2); }
  const unknown = args.find(a => a.startsWith("-"));
  if (unknown) { console.error(`unknown option ${unknown}\n${INIT_HELP}`); process.exit(1); }
  const dir = resolve(args[0] ?? ".");
  try {
    for (const f of initProject({ dir, sources: from.length ? from : undefined })) console.log(f);
    console.log(`\nnext:${args[0] ? ` cd ${args[0]} &&` : ""} fhirtone suites && fhirtone run fhir-r4#crud --server hapi`);
    process.exit(0);
  } catch (e) { console.error((e as Error).message); process.exit(1); }
}
if (cmd === "new") {
  const { newSuite, newCase, newServer, suitesRoot, serversRoot } = await import("./new");
  const title = flag("title"), description = flag("description"), scope = flag("scope");
  const spec = flag("spec"), specVersion = flag("spec-version");
  const [kind, a, b] = args;
  try {
    let files: string[];
    if (kind === "suite" && a && !b) {
      if (!!spec !== !!specVersion) throw new Error("--spec and --spec-version go together");
      files = newSuite({ root: suitesRoot(process.cwd()), id: a, title, description, scope, spec: spec ? { canonical: spec, version: specVersion! } : undefined });
    } else if (kind === "case" && a && b) {
      files = newCase({ suiteDir: join(suitesRoot(process.cwd()), a), id: b, title });
    } else if (kind === "server" && a && !b) {
      files = newServer({ root: serversRoot(process.cwd()), id: a, title });
    } else throw new Error(`usage:
  fhirtone new suite <id> [--title T] [--description D] [--scope npm-scope] [--spec URL --spec-version V]
  fhirtone new case <suite> <id> [--title T]
  fhirtone new server <id> [--title T]`);
    for (const f of files) console.log(f);
    process.exit(0);
  } catch (e) { console.error((e as Error).message); process.exit(1); }
}
if (cmd === "ui") { await import("./ui/server"); await new Promise(()=>{}); }
const bool = (n: string) => { const i = args.indexOf(`--${n}`); if (i < 0) return false; args.splice(i, 1); return true; };
const INSPECT_HELP = `read stored runs (no server is started, nothing is written):
  fhirtone runs [--limit 20]                       saved runs, newest first: id, status, suites × servers, counts
  fhirtone results [run-id|latest] [--server a,b] [--status fail,error] [--suite s]
                                                   one line per test: status, server, suite#test, reason or message
  fhirtone show <suite#test> --server <id> [--run <run-id|latest>] [--body] [--previous]
                                                   one test on one server: status, message/reason, rule, suite and
                                                   server version, every HTTP call (method path → status);
                                                   --body adds request/response headers and bodies;
                                                   --previous compares with the newest earlier finished run that
                                                   has this test on this server (status, versions, why, HTTP)
  latest = the newest finished run; every answer names the real run id — pass it on to read the same run.
  --json prints the same data as JSON. Exit 0 = answered (an empty selection too), 2 = unknown run, suite,
  server, status or test.`;
if (cmd === "runs" || cmd === "results" || cmd === "show") {
  if (bool("help") || bool("h")) { console.log(INSPECT_HELP); process.exit(0); }
  const json = bool("json"), body = bool("body"), previous = bool("previous");
  const list = (n: string) => flag(n)?.split(",").map(x => x.trim()).filter(Boolean);
  const limit = Number(flag("limit") ?? 20), server = list("server"), status = list("status"), suite = list("suite"), runFlag = flag("run");
  const cfgPath = resolve(flag("config") ?? "fhirtone.config.ts"), sFlag = flag("store");
  const cfg = existsSync(cfgPath) ? (await import(cfgPath)).default : {};
  const { openStore } = await import("./store");
  const I = await import("./inspect");
  const store = await openStore(sFlag ?? cfg.store, dirname(cfgPath), resolve(dirname(cfgPath), flag("out") ?? cfg.out ?? ".fhirtone/reports"));
  const print = (data: unknown, text: string) => console.log(json ? JSON.stringify(data, null, 2) : text);
  try {
    if (cmd === "runs") { const rows = await I.listRuns(store, limit); print(rows, I.runsText(rows)); }
    else if (cmd === "results") {
      if (args.length > 1) throw new I.NotFound(`usage: fhirtone results [run-id|latest] [--server a,b] [--status fail,error] [--suite s]`);
      const v = I.selectResults(await I.pickRun(store, args[0] ?? runFlag), { server, status, suite }); print(v, I.resultsText(v));
    } else {
      const [ref] = args, at = ref?.indexOf("#") ?? -1;
      if (args.length !== 1 || at < 1 || !server || server.length !== 1) throw new I.NotFound(`usage: fhirtone show <suite#test> --server <id> [--run <run-id|latest>] [--body] [--previous]`);
      const run = await I.pickRun(store, runFlag), q = { suite: ref.slice(0, at), test: ref.slice(at + 1), server: server[0] };
      const v = I.testDetail(run, { ...q, bodies: body });
      if (!previous) print(v, I.testText(v));
      else { const p = await I.previousDetail(store, run, q); print({ ...v, previous: p }, `${I.testText(v)}\n\n${I.compareText(v, p)}`); }
    }
  } catch (e) {
    if (!(e instanceof I.NotFound)) throw e;
    console.error(json ? JSON.stringify({ error: e.message }) : `fhirtone: ${e.message}`); process.exitCode = 2;
  } finally { await store.close?.(); }
  process.exit(process.exitCode || 0);
}
if (!["run", "ls", "copy", "plan", "caps", "report", "repl", "suites"].includes(cmd ?? "")) {
  console.log(`usage:
  fhirtone docs [topic]                           reference docs of this version: suite-package, testsuite, match, server
  fhirtone init [dir] [--from <source>…]          new test project: fhirtone.config.ts (sources: . + fhirtone repo), .gitignore
  fhirtone new suite <id> [--title T] [--spec URL --spec-version V]   scaffold a suite package (docs/suite-package.md)
  fhirtone new case <suite> <id> [--title T]      add cases/<id>.ts to a suite
  fhirtone new server <id> [--title T]            add servers/<id>/server.ts, attachable via <ID>_URL (docs/server.md)
                                                  generate test data inside a test with ctx.gen.patient({…}) etc.
                                                  (docs/testsuite.md#generators); new only scaffolds files
  fhirtone ui [--host 127.0.0.1] [--port 4790]     browse reports in the configured store
  fhirtone runs                                   saved runs: id, status, counts
  fhirtone results [run-id|latest] [--server a,b] [--status fail,error]   tests of a run, one per line
  fhirtone show <suite#test> --server <id> [--run id] [--body]   why one test got its status, with its HTTP calls
                                                  (fhirtone runs --help for details; --json on all three)
  fhirtone repl --server <id> [command …]        live read-only requests: metadata, read, search, get (repl --help)
  fhirtone report <run-id|latest> --out <file.html>    portable HTML report
  fhirtone ls                                     suites and servers in the registry / sources
  fhirtone run [suite[#test,…]…] [--server a,b]  run suites × servers, write results to the store
  fhirtone suites [text | suite | suite#case]     catalogue of available tests: list, drill down, search (suites --help)
  fhirtone plan <suite[#test,…]>                  tests with their features and fixtures, no server
  fhirtone caps --against <server>                print the server CapabilityStatement
  fhirtone caps <suite> [--against <server>]      the suite as a CapabilityStatement; or each feature vs a server
                                                  (yes = the test will run, not that it passes; exit 0 either way)
  fhirtone caps <suite> --coverage <cs.json|url>  requirements of a CapabilityStatement covered by the suite
  fhirtone copy --from <store> --to <store>       copy all runs between stores (files, sqlite:<file>, postgres://…)
  fhirtone --version
options: --config fhirtone.config.ts  --out dir  --store <spec>  --registry <git url or path>  --run-id <id>`);
  process.exit(!cmd || cmd === "--help" || cmd === "-h" || cmd === "help" ? 0 : 1);
}
const configPath = resolve(flag("config") ?? "fhirtone.config.ts");
let servers = flag("server")?.split(",");
const storeFlag = flag("store");
const runId = flag("run-id");
const config = existsSync(configPath) ? (await import(configPath)).default : {};
// a project may fix its servers and suites: fhirtone.config.ts { servers: ["aidbox"], suites: ["sql-on-fhir"] } — flags still win
if (!servers && Array.isArray(config.servers)) servers = config.servers;
if (cmd === "run" && !args.length && Array.isArray(config.suites)) args.push(...config.suites);
const baseDir = dirname(configPath);
const out = flag("out");
const outDir = resolve(baseDir, (cmd === "report" ? undefined : out) ?? config.out ?? ".fhirtone/reports");
const registry = flag("registry") ?? config.registry;
const { openStore, copyStore } = await import("./store");
if (cmd === "report") {
  if (!out || args.length !== 1 || !/^[\w.-]+$/.test(args[0]) || [".",".."].includes(args[0])) {console.error("usage: fhirtone report <run-id|latest> --out FILE");process.exit(1);}
  const store=await openStore(storeFlag ?? config.store,baseDir,outDir);
  try {
    const {renderStatic,renderSnapshot}=await import("./ui/static");
    const id=args[0]; const run=id!=="latest" ? await store.getRun(id) : null;
    if (!run && (id!=="latest" || !(await store.cells()).length)) {console.error("Run not found: " + id);process.exitCode=1;}
    else {await Bun.write(resolve(out),run?await renderStatic(run):await renderSnapshot(store));console.log(resolve(out));}
  } finally {await store.close?.();}
  process.exit(process.exitCode || 0);
}
if (cmd === "copy") {
  const from = flag("from"), to = flag("to");
  if (!from || !to) { console.log("copy needs --from and --to"); process.exit(1); }
  const a = await openStore(from, baseDir, outDir), b = await openStore(to, baseDir, outDir);
  console.log(`${await copyStore(a, b)} runs copied ${a.name} → ${b.name}`);
  await a.close?.(); await b.close?.();
  process.exit(0);
}
const sources: string[] = [...(config.sources ?? [])];

// Registry: take only the entries this run needs (requested suites/servers, or all).
if (registry) {
  const { readRegistry, entrySource } = await import("./registry");
  const { entries } = await readRegistry(registry, baseDir, join(outDir, "..", "cache"));
  if (cmd === "ls") {
    for (const kind of ["suite", "server"]) {
      console.log(kind + "s:");
      for (const e of entries.filter(e => e.kind === kind)) console.log(`  ${e.id.padEnd(16)} ${e.title}  — ${e.owner}  [${e.repo}#${e.ref ?? "main"}]`);
    }
    process.exit(0);
  }
  const want = (e: { id: string; kind: string }) => e.kind === "suite" ? (!args.length || args.includes(e.id)) : (!servers || servers.includes(e.id));
  for (const e of entries) if (want(e)) sources.push(entrySource(e));
}
if (!sources.length) sources.push(".");

if (cmd === "repl") {
  const { REPL_HELP, repl } = await import("./repl");
  const json = args.includes("--json"); if (json) args.splice(args.indexOf("--json"), 1);
  if (args.includes("--help") || args.includes("-h") || !servers || servers.length !== 1) { console.log(REPL_HELP); process.exit(servers?.length === 1 || args.includes("--help") || args.includes("-h") ? 0 : 1); }
  const { discover, resolveSource } = await import("./sources");
  const srcs = [];
  for (const s of [...new Set(sources)]) srcs.push(await resolveSource(s, baseDir, join(outDir, "..", "cache")));
  const found = await discover(srcs, sv => ({ dir: sv.dir, runId: "repl", log: m => console.error(m), http: () => { throw new Error("no http in repl"); } }));
  const sv = found.servers.find(s => s.id === servers[0]);
  if (!sv) { console.error(`fhirtone: no server "${servers[0]}" (servers: ${found.servers.map(s => s.id).join(", ") || "none"})`); process.exit(2); }
  if (!sv.inst) { console.error(`fhirtone: repl needs a class adapter (servers/${sv.id}/server.ts)`); process.exit(2); }
  process.exit(await repl(sv.inst, sv.dir, args, { json, log: m => console.error(m) }));
}
if (cmd === "suites" && (args.includes("--help") || args.includes("-h"))) { const { SUITES_HELP } = await import("./catalog"); console.log(SUITES_HELP); process.exit(0); }
if (cmd === "plan" || cmd === "caps" || cmd === "suites") {
  const catJson = cmd === "suites" && args.includes("--json"); if (catJson) args.splice(args.indexOf("--json"), 1);
  const against = flag("against"), cov = flag("coverage");
  const { discover, findSuite, noSuiteError, npmSuiteSources, resolveSource } = await import("./sources");
  const R = await import("./requirements");
  const srcs = [];
  for (const s of [...new Set(sources)]) srcs.push(await resolveSource(s, baseDir, join(outDir, "..", "cache")));
  const npm = npmSuiteSources(baseDir);
  srcs.push(...npm.sources);
  const found = await discover(srcs, sv => ({ dir: sv.dir, runId: "plan", log: m => console.error(m), http: () => { throw new Error("no http while planning"); } }));
  const targetStatement = async (id: string) => {
    const sv = found.servers.find(s => s.id === id);
    if (!sv) throw new Error(`no server "${id}"`);
    if (sv.inst) {
      const { withClassServer } = await import("./class-server");
      return withClassServer(sv.inst, sv.dir, `caps-${crypto.randomUUID()}`, console.error, async cs => cs);
    }
    const key = sv.id.toUpperCase().replace(/[^A-Z0-9]/g, "_") + "_URL";
    if (!process.env[key]) throw new Error(`set ${key} to read its CapabilityStatement`);
    const { makeHttp } = await import("./http");
    const r = await makeHttp(process.env[key]!, sv.def.headers).fetch("metadata");
    if (r.status !== 200) throw new Error(`metadata → ${r.status}`);
    return r.json();
  };
  if (cmd === "suites") {
    const C = await import("./catalog");
    if (npm.missing.length) console.error(`note: declared in package.json but not installed: ${npm.missing.join(", ")} — run npm install`);
    try {
      const v = await C.catalog(found.suites, args.join(" "));
      console.log(catJson ? JSON.stringify(v, null, 2) : C.catalogText(v));
      process.exit(v.kind === "search" && !v.matches.length ? 1 : 0);
    } catch (e) {
      if (!(e instanceof C.CatalogNotFound)) throw e;
      console.error(catJson ? JSON.stringify({ error: e.message }) : `fhirtone: ${e.message}`); process.exit(2);
    }
  }
  if (!args.length && cmd === "caps" && against) {
    console.log(JSON.stringify(await targetStatement(against), null, 2));
    process.exit(0);
  }
  if (!args.length) { console.log(`${cmd} needs a suite`); process.exit(1); }
  let targetCaps: import("./types").Capabilities | undefined;
  for (const a of args) {
    const [id, only] = a.split("#");
    const base = findSuite(found.suites, id);
    if (!base) { console.error(noSuiteError(id, found.suites, npm.missing).message); process.exit(1); }
    const suite = { ...base, only: only?.split(",") };
    if (cmd === "plan") {
      const tests = await R.planOf(suite);
      if (only && !tests.length) { console.error(`suite ${id}: no test "${only}"`); process.exit(1); }
      const w = Math.max(...tests.map(t => t.id.length));
      for (const t of tests) {
        console.log(`${t.id.padEnd(w)}  ${t.level ? t.level + "  " : ""}${t.title}${t.readOnly ? "  (read-only)" : ""}`);
        if (t.spec) console.log(`${"".padEnd(w)}  rule: ${t.spec}`);
        for (const q of t.quote ?? []) console.log(`${"".padEnd(w)}  says: "${q.text.replace(/\s+/g, " ")}"${q.spec ? ` (${q.spec})` : ""}`);
        if (t.features.length) console.log(`${"".padEnd(w)}  features: ${t.features.join(", ")}`);
        for (const f of t.fixtures) console.log(`${"".padEnd(w)}  fixture ${f.key} (${f.steps.join(", ") || "empty"})${f.features.length ? " features: " + f.features.join(", ") : ""}`);
      }
    } else if (cov) {
      const rows = await R.coverage(suite, await R.readJson(/^https?:/.test(cov) ? cov : resolve(cov)));
      const w = Math.max(...rows.map(r => r.feature.length));
      for (const r of rows) console.log(`${(r.level || "-").padEnd(6)} ${r.feature.padEnd(w)}  ${r.tests.length ? "covered by " + r.tests.join(", ") : "not covered"}`);
      const shall = rows.filter(r => r.level === "SHALL");
      console.log(`\nSHALL: ${shall.filter(r => r.tests.length).length} of ${shall.length} covered · all: ${rows.filter(r => r.tests.length).length} of ${rows.length}`);
    } else if (against) {
      const { parseCaps } = await import("./caps");
      targetCaps ??= parseCaps(await targetStatement(against));
      const rows = await R.against(suite, targetCaps);
      const w = Math.max(...rows.map(r => r.feature.length));
      for (const r of rows) console.log(`${r.feature.padEnd(w)}  ${r.answer.padEnd(12)} ${r.answer === "yes" ? "" : (r.reason ?? "") + "  "}(${r.tests.join(", ")})`);
    } else console.log(JSON.stringify(await R.suiteCapabilityStatement(suite), null, 2));
  }
  process.exit(0);
}

const { run } = await import("./run");
if (cmd === "ls") {
  // No registry: list what the configured sources and installed suite packages provide.
  const { discover, npmSuiteSources, resolveSource } = await import("./sources");
  const srcs = [];
  for (const s of [...new Set(sources)]) srcs.push(await resolveSource(s, baseDir, join(outDir, "..", "cache")));
  srcs.push(...npmSuiteSources(baseDir).sources);
  const found = await discover(srcs, sv => ({ dir: sv.dir, runId: "ls", log: m => console.error(m), http: () => { throw new Error("no http in ls"); } }));
  console.log("suites:");
  for (const s of found.suites) console.log(`  ${s.id.padEnd(16)} ${s.title ?? s.id}  [${s.source.spec}]`);
  console.log("servers:");
  for (const s of found.servers) console.log(`  ${s.id.padEnd(16)} ${s.def?.title ?? s.id}  [${s.source.spec}]`);
  process.exit(0);
}
const store = await openStore(storeFlag ?? config.store, baseDir, outDir);
let r: Awaited<ReturnType<typeof run>>;
try { r = await run({ sources, baseDir, outDir, suites: args, servers, runId, store }); }
catch (e) { await store.close?.(); fatal(e); throw e; }
await store.close?.();
const c = (s: string) => r.results.filter(x => x.status === s).length;
console.log(`\n${r.results.length} results: ${c("pass")} pass, ${c("fail")} fail, ${c("unsupported")} unsupported, ${c("error")} error`);
console.log(`report: ${join(r.dir, "matrix.html")}`);
process.exit(c("fail") + c("error") ? 1 : 0);
