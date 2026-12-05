type Model = Awaited<ReturnType<Context["fns"]["ft"]["model"]>>;

/**
 * Newest result of every test of a suite on every server: test id → server id → status, reason and message.
 * @param opts.model Home-page model from ft.model.
 * @param opts.suite Suite id.
 */
export default async function (ctx: Context, _session: Session | null, opts: { model: Model; suite: string }): Promise<Record<string, Record<string, { status: string; reason?: string; message?: string }>>> {
    const { store } = await ctx.fns.ft.store({});
    const out: Record<string, Record<string, { status: string; reason?: string; message?: string }>> = {};
    await Promise.all(opts.model.servers.map(async s => {
        const c = opts.model.latest[opts.suite]?.[s.id];
        if (!c) return;
        for (const r of await store.results(c.runId, opts.suite, s.id)) (out[r.test] ??= {})[s.id] = { status: r.status, reason: r.reason, message: r.message };
    }));
    return out;
}
