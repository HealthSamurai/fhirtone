import { statSync } from "node:fs";
import { join, normalize } from "node:path";

/**
 * What a native test declares — features, fixtures, read-only, tags, order, timeout and its own `data` (inputs and
 * expected values) — read by importing its case file as the runner does (again after the file changes).
 * Null for bun:test files, unknown tests and files that fail to load.
 * @param opts.suite Suite id.
 * @param opts.file Case file, relative to the suite folder.
 * @param opts.name Test key in its case: `vread` for `crud/vread`, `basic.basic-attribute` for `engine/basic.basic-attribute`.
 */
export default async function (ctx: Context, _session: Session | null, opts: { suite: string; file: string; name: string }): Promise<{
    features: string[]; fixtures: string[]; readOnly: boolean; tags: string[]; after: string[]; timeoutMs?: number; data: Record<string, unknown>; quote: { text: string; spec?: string; author?: string }[]; level?: string;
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
            timeoutMs: typeof t.timeoutMs === "number" ? t.timeoutMs : undefined,
            data: t.data && typeof t.data === "object" && !Array.isArray(t.data) ? t.data : {},
            level: typeof t.level === "string" ? t.level : undefined,
            quote: ((q: unknown) => (Array.isArray(q) ? q : q === undefined ? [] : [q]).flatMap((x: unknown) => typeof x === "string" ? [{ text: x }] : x && typeof x === "object" && typeof (x as { text?: unknown }).text === "string" ? [{ text: (x as { text: string }).text, spec: typeof (x as { spec?: unknown }).spec === "string" ? (x as { spec: string }).spec : undefined, author: typeof (x as { author?: unknown }).author === "string" ? (x as { author: string }).author : undefined }] : []))(t.quote),
        };
    } catch (e) {
        console.error(`ft.testDef ${opts.file}: ${e instanceof Error ? e.message : e}`);
        return null;
    }
}
