// A suite package: fhirtone/suites/<id>/package.json with a "fhirtone" key, and cases/ (docs/suite-package.md).
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Suite } from "./types";

/** The "fhirtone" key of a suite package.json. Only data: read without running any code. */
export interface SuiteManifest {
  /** Short display name (matrix row). Default: the suite id. */
  title?: string;
  /** The specification the suite checks. */
  spec?: { canonical: string; version: string };
  /** Case ids in display and run order. Default: every file in cases/, sorted. */
  cases?: string[];
  /** FHIR packages the server must have, "hl7.fhir.us.core@6.1.0" (planned). */
  packages?: string[];
  /** Default timeout of every test, ms. */
  timeoutMs?: number;
}

/** The parts of package.json fhirtone reads. */
export interface SuitePackageJson {
  name?: string;
  version?: string;
  description?: string;
  keywords?: string[];
  fhirtone: SuiteManifest;
  [k: string]: unknown;
}

const KEYS = new Set(["title", "spec", "cases", "packages", "timeoutMs"]);
const ID = /^[a-z0-9][a-z0-9-]*$/;

/** Read and check `<dir>/package.json`. Throws on a missing "fhirtone" key or an unknown key inside it. */
export function readSuitePackage(dir: string): SuitePackageJson {
  const f = join(dir, "package.json");
  if (!existsSync(f)) throw new Error(`${f} not found — create the suite first: fhirtone new suite <id>`);
  const pkg = JSON.parse(readFileSync(f, "utf8"));
  const m = pkg.fhirtone;
  if (!m || typeof m !== "object" || Array.isArray(m)) throw new Error(`${f}: no "fhirtone" key — not a suite package`);
  for (const k of Object.keys(m)) if (!KEYS.has(k)) throw new Error(`${f}: unknown key fhirtone.${k} (allowed: ${[...KEYS].join(", ")})`);
  if (m.title !== undefined && typeof m.title !== "string") throw new Error(`${f}: fhirtone.title must be a string`);
  if (m.spec !== undefined && (typeof m.spec?.canonical !== "string" || typeof m.spec?.version !== "string")) throw new Error(`${f}: fhirtone.spec must be { canonical, version }`);
  if (m.cases !== undefined && (!Array.isArray(m.cases) || m.cases.some((c: unknown) => typeof c !== "string" || !ID.test(c)))) throw new Error(`${f}: fhirtone.cases must be a list of case ids (${ID})`);
  if (m.timeoutMs !== undefined && !(typeof m.timeoutMs === "number" && m.timeoutMs > 0)) throw new Error(`${f}: fhirtone.timeoutMs must be a positive number`);
  return pkg;
}

/** Case files in cases/: "<id>.ts" (native) or "<id>.test.ts" (bun:test). */
export function caseFiles(dir: string): { id: string; file: string; bun: boolean }[] {
  const d = join(dir, "cases");
  if (!existsSync(d)) return [];
  return readdirSync(d).filter(f => /\.tsx?$/.test(f) && !f.endsWith(".d.ts")).sort().map(f => {
    const bun = /\.test\.tsx?$/.test(f);
    return { id: f.replace(/(\.test)?\.tsx?$/, ""), file: join("cases", f), bun };
  });
}

/** The suite at `dir` (id = folder name) from its package.json, cases resolved and checked. */
export function loadSuitePackage(dir: string, id: string): Omit<Suite, "source"> {
  const pkg = readSuitePackage(dir);
  const m = pkg.fhirtone;
  const short = pkg.name?.replace(/^@[^/]+\//, "");
  if (short && short !== id) throw new Error(`${dir}/package.json: name "${pkg.name}" does not match the folder "${id}"`);
  const files = caseFiles(dir);
  for (const f of files) if (!ID.test(f.id)) throw new Error(`${dir}/${f.file}: case id "${f.id}" must match ${ID}`);
  const order = m.cases ?? files.map(f => f.id);
  for (const c of order) if (!files.some(f => f.id === c)) throw new Error(`${dir}: case "${c}" is listed in fhirtone.cases but cases/${c}.ts does not exist`);
  for (const f of files) if (!order.includes(f.id)) throw new Error(`${dir}: ${f.file} is not listed in fhirtone.cases`);
  if (new Set(order).size !== order.length) throw new Error(`${dir}: fhirtone.cases has duplicates`);
  const kinds = new Set(files.map(f => f.bun));
  if (kinds.size > 1) throw new Error(`${dir}: cases/ mixes native (<id>.ts) and bun:test (<id>.test.ts) files`);
  const bun = files.length > 0 && files[0].bun;
  return {
    id, dir, title: m.title ?? id, version: pkg.version, description: pkg.description || undefined, spec: m.spec,
    cases: order, timeoutMs: m.timeoutMs,
    framework: bun ? "bun" : "native",
    ...(bun ? { tests: order.map(c => files.find(f => f.id === c)!.file) } : {}),
  };
}
