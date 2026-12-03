import type { RunData } from "../../../src/store";

/**
 * Read one run (info, plan, results with HTTP exchanges) from the store, cached in memory
 * once the run is finished — finished runs never change.
 * @param opts.id Run id.
 */
export default async function (ctx: Context, _session: Session | null, opts: { id: string }): Promise<RunData | null> {
    const cache: Map<string, RunData> = ((ctx.state as any).ft ??= {}).runs ??= new Map();
    const hit = cache.get(opts.id);
    if (hit) return hit;
    const { store } = await ctx.fns.ft.store({});
    const run = await store.getRun(opts.id);
    if (run && run.info.status !== "running") {
        if (cache.size > 20) cache.delete(cache.keys().next().value!);
        cache.set(opts.id, run);
    }
    return run;
}
