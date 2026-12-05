import { existsSync } from "node:fs";
import { join, resolve } from "node:path";

/**
 * Folder of a suite in the configured local sources (suites/<id> or fhirtone/suites/<id>), or null.
 * @param opts.suite Suite id.
 */
export default async function (ctx: Context, _session: Session | null, opts: { suite: string }): Promise<string | null> {
    if (!/^[\w.-]+$/.test(opts.suite)) return null;
    const { baseDir, config } = await ctx.fns.ft.store({});
    for (const spec of (config.sources ?? ["."]) as string[]) {
        if (spec.startsWith("git+")) continue;
        const dir = resolve(baseDir, spec);
        for (const root of [join(dir, "fhirtone", "suites"), join(dir, "suites")])
            if (existsSync(join(root, opts.suite))) return join(root, opts.suite);
    }
    return null;
}
