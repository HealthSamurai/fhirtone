#!/usr/bin/env bun
// fhirtone run [suite…] [--server a,b] [--config fhirtone.config.ts] [--out .fhirtone/reports]
//
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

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

if (!["run", "ls", "copy", "plan", "caps"].includes(cmd ?? "")) {
  console.log(`usage:
  fhirtone ls                                     suites and servers in the registry / sources
  fhirtone run [suite[#test,…]…] [--server a,b]  run suites × servers, write results to the store
  fhirtone plan <suite[#test,…]>                  tests with their features and fixtures, no server
  fhirtone caps <suite> [--against <server>]      the suite as a CapabilityStatement; or each feature vs a server
  fhirtone caps <suite> --coverage <cs.json|url>  requirements of a CapabilityStatement covered by the suite
  fhirtone copy --from <store> --to <store>       copy all runs between stores (files, sqlite:<file>, postgres://…)
options: --config fhirtone.config.ts  --out dir  --store <spec>  --registry <git url or path>  --run-id <id>`);
  process.exit(cmd ? 1 : 0);
}
const configPath = resolve(flag("config") ?? "fhirtone.config.ts");
const servers = flag("server")?.split(",");
const storeFlag = flag("store");
const runId = flag("run-id");
const config = existsSync(configPath) ? (await import(configPath)).default : {};
const baseDir = dirname(configPath);
const outDir = resolve(baseDir, flag("out") ?? config.out ?? ".fhirtone/reports");
const registry = flag("registry") ?? config.registry;
const { openStore, copyStore } = await import("./store");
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

if (cmd === "plan" || cmd === "caps") {
  const against = flag("against"), cov = flag("coverage");
  const { discover, resolveSource } = await import("./sources");
  const R = await import("./requirements");
  const srcs = [];
  for (const s of [...new Set(sources)]) srcs.push(await resolveSource(s, baseDir, join(outDir, "..", "cache")));
  const found = await discover(srcs, sv => ({ dir: sv.dir, runId: "plan", log: m => console.error(m), http: () => { throw new Error("no http while planning"); } }));
  if (!args.length) { console.log(`${cmd} needs a suite`); process.exit(1); }
  for (const a of args) {
    const [id, only] = a.split("#");
    const base = found.suites.find(s => s.id === id);
    if (!base) { console.error(`no suite "${id}"`); process.exit(1); }
    const suite = { ...base, only: only?.split(",") };
    if (cmd === "plan") {
      const tests = await R.planOf(suite);
      if (only && !tests.length) { console.error(`suite ${id}: no test "${only}"`); process.exit(1); }
      const w = Math.max(...tests.map(t => t.id.length));
      for (const t of tests) {
        console.log(`${t.id.padEnd(w)}  ${t.title}${t.readOnly ? "  (read-only)" : ""}`);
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
      const sv = found.servers.find(s => s.id === against);
      if (!sv) { console.error(`no server "${against}"`); process.exit(1); }
      const { parseCaps, readCaps } = await import("./caps");
      let caps;
      if (sv.inst) { const r = await sv.inst.capabilities(); if (r.status !== 200) throw new Error(`metadata → ${r.status}`); caps = parseCaps(r.body); }
      else {
        const url = process.env[sv.id.toUpperCase().replace(/[^A-Z0-9]/g, "_") + "_URL"];
        if (!url) { console.error(`set ${sv.id.toUpperCase()}_URL to read its CapabilityStatement`); process.exit(1); }
        const { makeHttp } = await import("./http");
        caps = await readCaps(makeHttp(url, sv.def.headers));
      }
      const rows = await R.against(suite, caps);
      const w = Math.max(...rows.map(r => r.feature.length));
      for (const r of rows) console.log(`${r.feature.padEnd(w)}  ${r.answer.padEnd(12)} ${r.answer === "yes" ? "" : (r.reason ?? "") + "  "}(${r.tests.join(", ")})`);
    } else console.log(JSON.stringify(await R.suiteCapabilityStatement(suite), null, 2));
  }
  process.exit(0);
}

const { run } = await import("./run");
if (cmd === "ls") { console.log("ls needs a registry (--registry or config.registry)"); process.exit(1); }
const store = await openStore(storeFlag ?? config.store, baseDir, outDir);
const r = await run({ sources, baseDir, outDir, suites: args, servers, runId, store });
await store.close?.();
const c = (s: string) => r.results.filter(x => x.status === s).length;
console.log(`\n${r.results.length} results: ${c("pass")} pass, ${c("fail")} fail, ${c("unsupported")} unsupported, ${c("error")} error`);
console.log(`report: ${join(r.dir, "matrix.html")}`);
process.exit(c("fail") + c("error") ? 1 : 0);
