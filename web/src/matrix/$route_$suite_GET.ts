/** GET /matrix/:suite?open=1 — one suite's tbody of the matrix, expanded or collapsed (htmx fragment). */
export default async function (ctx: Context, session: Session | null, opts: { params: { suite: string } }) {
    const M = await ctx.fns.ft.model({});
    const suite = M.groups.flatMap(g => g.suites).find(s => s.id === opts.params.suite);
    if (!suite) return new Response("no such suite", { status: 404 });
    const html = await ctx.fns.matrix.suiteBody({ model: M, suite, open: session?.url?.searchParams.get("open") === "1" });
    return new Response(html, { headers: { "content-type": "text/html; charset=utf-8" } });
}
