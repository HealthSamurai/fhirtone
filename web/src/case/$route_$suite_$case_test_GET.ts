/** GET /case/:suite/:case/test?id=<test id> — the body of one test row (htmx fragment): highlighted source and each server's outcome. */
export default async function (ctx: Context, session: Session | null, opts: { params: { suite: string; case: string } }) {
    const html = await ctx.fns.case.testBody({ suite: opts.params.suite, test: session?.url?.searchParams.get("id") ?? "" });
    return new Response(html, { headers: { "content-type": "text/html; charset=utf-8" } });
}
