#!/usr/bin/env bun
// fhirtone run [suite…] [--server a,b] [--config fhirtone.config.ts] [--out .fhirtone/reports]
//
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

const args = process.argv.slice(2);
const cmd = args.shift();
const flag = (n: string) => { const i = args.indexOf(`--${n}`); if (i < 0) return undefined; const v = args[i + 1]; args.splice(i, 2); return v; };

if (cmd !== "run" && cmd !== "ls" && cmd !== "copy") {
  console.log(`usage:
  fhirtone ls                                     suites and servers in the registry / sources
  fhirtone run [suite…] [--server a,b]            run suites × servers, write results to the store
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

const { run } = await import("./run");
if (cmd === "ls") { console.log("ls needs a registry (--registry or config.registry)"); process.exit(1); }
const store = await openStore(storeFlag ?? config.store, baseDir, outDir);
const r = await run({ sources, baseDir, outDir, suites: args, servers, runId, store });
await store.close?.();
const c = (s: string) => r.results.filter(x => x.status === s).length;
console.log(`\n${r.results.length} results: ${c("pass")} pass, ${c("fail")} fail, ${c("unsupported")} unsupported, ${c("error")} error`);
console.log(`report: ${join(r.dir, "matrix.html")}`);
process.exit(c("fail") + c("error") ? 1 : 0);
