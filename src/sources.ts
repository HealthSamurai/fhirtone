// Resolve sources (local path or git URL) and discover suites and servers by convention:
//   <source>/fhirtone/suites/<id>/package.json with a "fhirtone" key + cases/  (docs/suite-package.md)
//   <source>/fhirtone/servers/<id>/server.ts
//   or <source>/suites/<id>, <source>/servers/<id> (this monorepo)
import { isServerClass } from "./server";
import { existsSync, lstatSync, mkdirSync, readdirSync, symlinkSync } from "node:fs";
import { join, resolve } from "node:path";
import { $ } from "bun";
import type { Server, ServerDef, ServerEnv, SourceInfo, Suite, SuiteDef } from "./types";
import { loadSuitePackage } from "./suite-package";
import { COMPILED } from "./self";

const FHIRTONE_ROOT = resolve(import.meta.dir, "..");

/** Suite and server code does `import … from "fhirtone"`: make that resolve to this fhirtone checkout. */
function linkSdk(dir: string) {
  if (COMPILED) return; // the binary resolves "fhirtone" itself (src/self.ts)
  const nm = join(dir, "node_modules");
  const link = join(nm, "fhirtone");
  try { lstatSync(link); return; } catch {}
  mkdirSync(nm, { recursive: true });
  symlinkSync(FHIRTONE_ROOT, link);
}

export async function resolveSource(spec: string, baseDir: string, cacheDir: string): Promise<SourceInfo> {
  // git: "git+<url>#<ref>"   path: anything else
  if (spec.startsWith("git+")) {
    const [url, ref = "HEAD"] = spec.slice(4).split("#");
    const dir = join(cacheDir, Bun.hash(url).toString(16));
    if (!existsSync(dir)) { mkdirSync(cacheDir, { recursive: true }); await $`git clone -q ${url} ${dir}`.quiet(); }
    else await $`git -C ${dir} fetch -q --force origin`.quiet().nothrow();
    const target = ref === "HEAD" ? "origin/HEAD" : (await $`git -C ${dir} rev-parse -q --verify origin/${ref}`.quiet().nothrow()).exitCode === 0 ? `origin/${ref}` : ref;
    const co = await $`git -C ${dir} checkout -q --detach ${target}`.quiet().nothrow();
    if (co.exitCode) throw new Error(`${spec}: cannot check out ${ref}`);
    linkSdk(dir);
    const sha = (await $`git -C ${dir} rev-parse HEAD`.text()).trim();
    return { spec, dir, sha };
  }
  const dir = resolve(baseDir, spec);
  if (!existsSync(dir)) throw new Error(`source not found: ${spec} (${dir})`);
  const sha = (await $`git -C ${dir} rev-parse HEAD`.quiet().nothrow().text()).trim() || undefined;
  linkSdk(dir);
  const dirty = sha ? (await $`git -C ${dir} status --porcelain`.quiet().nothrow().text()).trim().length > 0 : undefined;
  return { spec, dir, sha, dirty };
}

const subdirs = (d: string) => existsSync(d) ? readdirSync(d, { withFileTypes: true }).filter(e => e.isDirectory()).map(e => e.name).sort() : [];

const layout = (dir: string, kind: string): [string, string][] =>
  [join(dir, "fhirtone", kind), join(dir, kind)].flatMap(root => subdirs(root).map(id => [root, id] as [string, string]));

export async function discover(sources: SourceInfo[], env: (server: Server) => ServerEnv) {
  const suites: Suite[] = [];
  const servers: Server[] = [];
  const seen = new Map<string, string>();
  const claim = (kind: string, id: string, src: SourceInfo) => {
    const k = `${kind}:${id}`;
    if (seen.has(k)) throw new Error(`${kind} "${id}" is defined twice: in ${seen.get(k)} and in ${src.spec}`);
    seen.set(k, src.spec);
  };
  for (const src of sources) {
    // fhirtone/suites/<id> in any repo; suites/<id> at the root of the fhirtone monorepo
    for (const [root, id] of layout(src.dir, "suites")) {
      const dir = join(root, id);
      claim("suite", id, src);
      if (existsSync(join(dir, "package.json"))) { suites.push({ ...loadSuitePackage(dir, id), source: src }); continue; }
      // Legacy single-file suite: suite.ts with a test map (native) or bun:test files around it.
      const f = join(dir, "suite.ts");
      const def: SuiteDef = existsSync(f) ? (await import(f)).default ?? {} : {};
      suites.push({ ...def, id, dir, framework: def.framework ?? ((def as any).tests && typeof (def as any).tests === "object" && !Array.isArray((def as any).tests) ? "native" : "bun"), source: src });
    }
    for (const [root, id] of layout(src.dir, "servers")) {
      const dir = join(root, id);
      const f = join(dir, "server.ts");
      if (!existsSync(f)) continue;
      claim("server", id, src);
      const server: Server = { id, dir, source: src, def: undefined as unknown as ServerDef };
      const exp = (await import(f)).default;
      if (isServerClass(exp)) {
        server.inst = new exp();
        server.inst.id = id;
        server.def = { title: server.inst.title ?? id, fhirVersion: "" };
      } else server.def = typeof exp === "function" ? exp(env(server)) : exp;
      servers.push(server);
    }
  }
  return { suites, servers };
}
