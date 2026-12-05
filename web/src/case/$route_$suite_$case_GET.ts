/** GET /case/:suite/:case — one case: its tests with a status per server; a test opens its code and outcomes. */
export default async function (ctx: Context, _session: Session | null, opts: { params: { suite: string; case: string } }) {
    return { title: `fhirtone · ${opts.params.suite} · ${opts.params.case}`, main: await ctx.fns.case.page({ suite: opts.params.suite, case: opts.params.case }) };
}
