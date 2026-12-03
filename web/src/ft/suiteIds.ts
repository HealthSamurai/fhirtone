import { existsSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";

/**
 * Ids of the suites that exist now in the configured local sources (folders under suites/ or
 * fhirtone/suites/). Results of suites renamed or removed since stay in the store but are not shown.
 * Returns null when a source is a git URL (its suites are not on disk until a run checks it out).
 */
export default async function (ctx: Context, _session: Session | null, _opts: {}): Promise<Set<string> | null> {
    const { baseDir, config } = await ctx.fns.ft.store({});
    const ids = new Set<string>();
    for (const spec of (config.sources ?? ["."]) as string[]) {
        if (spec.startsWith("git+")) return null;
        const dir = resolve(baseDir, spec);
        for (const root of [join(dir, "fhirtone", "suites"), join(dir, "suites")])
            if (existsSync(root)) for (const e of readdirSync(root, { withFileTypes: true })) if (e.isDirectory()) ids.add(e.name);
    }
    return ids;
}
