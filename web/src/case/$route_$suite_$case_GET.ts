/** GET /case/:suite/:case?open=<test id> — one case: its tests with a status per server; a test opens its code and outcomes. */
export default async function (ctx: Context, session: Session | null, opts: { params: { suite: string; case: string } }) {
    const open = session?.url?.searchParams.get("open") ?? undefined;
    return { title: `fhirtone · ${opts.params.suite} · ${opts.params.case}`, main: await ctx.fns.case.page({ suite: opts.params.suite, case: opts.params.case, open }) };
}
