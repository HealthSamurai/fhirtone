import { statSync } from "node:fs";
import { join, normalize } from "node:path";

/**
 * What a native test declares — features, fixtures, read-only, tags, order, timeout and, for a test made by cases(),
 * its row — read by importing its case file as the runner does (again after the file changes).
 * Null for bun:test files, unknown tests and files that fail to load.
 * @param opts.suite Suite id.
 * @param opts.file Case file, relative to the suite folder.
 * @param opts.name Test key in its case: `vread` for `crud/vread`, `read-unknown.patient` for a cases() row.
 */
export default async function (ctx: Context, _session: Session | null, opts: { suite: string; file: string; name: string }): Promise<{
    features: string[]; fixtures: string[]; readOnly: boolean; tags: string[]; after: string[]; timeoutMs?: number; row?: unknown;
} | null> {
    const dir = await ctx.fns.ft.suiteDir({ suite: opts.suite });
    if (!dir || normalize(opts.file).startsWith("..") || /\.test\.[cm]?[jt]sx?$/.test(opts.file)) return null;
    const path = join(dir, opts.file);
    try {
        const mod = await import(`${path}?mtime=${statSync(path).mtimeMs}`);
        const t = mod.default?.tests?.[opts.name];
        if (!t || typeof t !== "object") return null;
        const list = (v: unknown) => Array.isArray(v) ? v.map(String) : [];
        return {
            features: list(t.features), fixtures: list(t.fixtures), readOnly: t.readOnly === true, tags: list(t.tags), after: list(t.after),
            timeoutMs: typeof t.timeoutMs === "number" ? t.timeoutMs : undefined, row: t.data?.row,
        };
    } catch {
        return null;
    }
}
