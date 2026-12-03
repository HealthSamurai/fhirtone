/** GET /cell/:suite/:server — tests of one matrix cell with failure messages and HTTP evidence. */
export default async function (ctx: Context, _session: Session | null, opts: { params: { suite: string; server: string } }) {
    return { title: `fhirtone · ${opts.params.suite} · ${opts.params.server}`, main: await ctx.fns.cell.page({ suite: opts.params.suite, server: opts.params.server }) };
}
