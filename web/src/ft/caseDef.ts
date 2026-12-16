import { statSync } from "node:fs";
import { join, normalize } from "node:path";

/**
 * What a case declares about itself — its spec page and the quote of what that page says the case covers — read by
 * importing its case file as the runner does (again after the file changes). Null for bun:test files and files
 * that fail to load.
 * @param opts.suite Suite id.
 * @param opts.file Case file, relative to the suite folder.
 */
export default async function (ctx: Context, _session: Session | null, opts: { suite: string; file: string }): Promise<{ spec?: string; quote?: string } | null> {
    const dir = await ctx.fns.ft.suiteDir({ suite: opts.suite });
    if (!dir || normalize(opts.file).startsWith("..") || /\.test\.[cm]?[jt]sx?$/.test(opts.file)) return null;
    const path = join(dir, opts.file);
    try {
        const def = (await import(`${path}?mtime=${statSync(path).mtimeMs}`)).default;
        return {
            spec: typeof def?.spec === "string" ? def.spec : undefined,
            quote: typeof def?.quote === "string" ? def.quote : undefined,
        };
    } catch (e) {
        console.error(`ft.caseDef ${opts.file}: ${e instanceof Error ? e.message : e}`);
        return null;
    }
}
