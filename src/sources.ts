// Resolve sources (local path or git URL) and discover suites and servers by convention:
//   <source>/fhirtone/suites/<id>/package.json with a "fhirtone" key + cases/  (docs/suite-package.md)
//   <source>/fhirtone/servers/<id>/server.ts
//   or <source>/suites/<id>, <source>/servers/<id> (this monorepo)
import { isServerClass } from "./server";
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, symlinkSync } from "node:fs";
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

/** Suite packages installed as direct dependencies of the project at baseDir: each `dependencies` /
 *  `devDependencies` entry of <baseDir>/package.json whose node_modules/<name>/package.json has a
 *  "fhirtone" key. Only reads node_modules — nothing is downloaded; `npm install` / `bun add` does that.
 *  Returns the sources and the declared names that are not installed (for error messages). */
export function npmSuiteSources(baseDir: string): { sources: SourceInfo[]; missing: string[] } {
  const f = join(baseDir, "package.json");
  if (!existsSync(f)) return { sources: [], missing: [] };
  const pkg = JSON.parse(readFileSync(f, "utf8"));
  const names = [...new Set([...Object.keys(pkg.dependencies ?? {}), ...Object.keys(pkg.devDependencies ?? {})])].sort();
  const sources: SourceInfo[] = [], missing: string[] = [];
  for (const name of names) {
    if (name === "fhirtone") continue;
    const dir = join(baseDir, "node_modules", name);
    const pf = join(dir, "package.json");
    if (!existsSync(pf)) { missing.push(name); continue; }
    const dep = JSON.parse(readFileSync(pf, "utf8"));
    if (!dep.fhirtone || typeof dep.fhirtone !== "object") continue;
    sources.push({ spec: `npm:${name}@${dep.version ?? "?"}`, dir: realpathSync(dir), package: name });
  }
  return { sources, missing };
}

/** Suite id of an npm package: its name without the scope, "@fhirtone/smoke" → "smoke". */
export const packageSuiteId = (name: string) => name.replace(/^@[^/]+\//, "");

/** Find a suite by what the user typed: its id ("smoke") or its npm package name ("@fhirtone/smoke"). */
export const findSuite = <S extends { id: string; source: SourceInfo }>(suites: S[], name: string) =>
  suites.find(s => s.id === name || (!!s.source.package && s.source.package === name));

/** "no suite X" with what is available, so a typo or a missing `npm install` is obvious. */
export function noSuiteError(name: string, suites: { id: string; source: SourceInfo }[], missing: string[] = []) {
  const have = suites.map(s => s.source.package ? `${s.id} (${s.source.package})` : s.id).join(", ") || "none";
  const notInstalled = missing.length ? `; declared in package.json but not installed: ${missing.join(", ")} — run npm install` : "";
  return new Error(`no suite "${name}" in the sources or installed packages (available: ${have}${notInstalled})`);
}

const subdirs = (d: string) => existsSync(d) ? readdirSync(d, { withFileTypes: true }).filter(e => e.isDirectory()).map(e => e.name).sort() : [];

const layout = (dir: string, kind: string): [string, string][] =>
  [join(dir, "fhirtone", kind), join(dir, kind)].flatMap(root => subdirs(root).map(id => [root, id] as [string, string]));

export async function discover(sources: SourceInfo[], env: (server: Server) => ServerEnv) {
  const suites: Suite[] = [];
  const servers: Server[] = [];
  const seen = new Map<string, SourceInfo>();
  const where = (src: SourceInfo, dir: string) => src.package ? `npm package ${src.package} (${dir})` : `source ${src.spec} (${dir})`;
  const dirOf = new Map<string, string>();
  const claim = (kind: string, id: string, src: SourceInfo, dir: string) => {
    const k = `${kind}:${id}`;
    const first = seen.get(k);
    if (first) {
      const both = [first, src];
      const pkgs = both.filter(x => x.package).map(x => x.package!), cfg = both.filter(x => !x.package).map(x => x.spec);
      // the fix names only the files that actually hold the two definitions
      const fix = pkgs.length === 2
        ? `both are direct dependencies in package.json; a suite id is the package name without its scope, so it must be unique even across scopes. Keep one of them: npm uninstall ${pkgs[0]} or npm uninstall ${pkgs[1]}.`
        : pkgs.length === 1
          ? `keep one: remove ${cfg[0]} from sources in fhirtone.config.ts (or rename the suite folder there), or npm uninstall ${pkgs[0]}.`
          : `remove one of ${cfg.map(c => JSON.stringify(c)).join(" and ")} from sources in fhirtone.config.ts${cfg[0] === cfg[1] ? "" : `, or rename one ${kind} folder`}.`;
      throw new Error(`${kind} "${id}" is defined twice: in ${where(first, dirOf.get(k)!)} and in ${where(src, dir)}. `
        + `${kind === "suite" ? "Suite" : "Server"} ids must be unique across sources and installed packages: ${fix}`);
    }
    seen.set(k, src); dirOf.set(k, dir);
  };
  for (const src of sources) {
    if (src.package) {  // an installed npm suite package: the package itself is the suite
      const id = packageSuiteId(src.package);
      claim("suite", id, src, src.dir);
      suites.push({ ...loadSuitePackage(src.dir, id), source: src });
      continue;
    }
    // fhirtone/suites/<id> in any repo; suites/<id> at the root of the fhirtone monorepo
    for (const [root, id] of layout(src.dir, "suites")) {
      const dir = join(root, id);
      claim("suite", id, src, dir);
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
      claim("server", id, src, dir);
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
