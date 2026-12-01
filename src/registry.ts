// A registry is a git repo (or folder) with suites/<id>.json and servers/<id>.json, each pointing at a repo.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { resolveSource } from "./sources";

export interface RegistryEntry { id: string; kind: "suite" | "server"; repo: string; ref?: string; title: string; owner: string; tags?: string[]; spec?: { canonical: string; version: string } }

export async function readRegistry(spec: string, baseDir: string, cacheDir: string) {
  const src = await resolveSource(spec, baseDir, cacheDir);
  const entries: RegistryEntry[] = [];
  for (const kind of ["suite", "server"] as const) {
    const d = join(src.dir, kind + "s");
    if (!existsSync(d)) continue;
    for (const f of readdirSync(d).filter(f => f.endsWith(".json")).sort()) {
      const e = JSON.parse(readFileSync(join(d, f), "utf8"));
      for (const k of ["repo", "title", "owner"]) if (!e[k]) throw new Error(`registry ${kind}s/${f}: missing "${k}"`);
      entries.push({ ...e, id: f.replace(/\.json$/, ""), kind });
    }
  }
  return { source: src, entries };
}

/** Git source spec for an entry: "git+<repo>#<ref>". */
export const entrySource = (e: RegistryEntry) => `${e.repo}#${e.ref ?? "main"}`;
