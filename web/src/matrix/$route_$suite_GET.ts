/** GET /matrix/:suite?open=1&cases=a,b&test=<id> — one suite's tbody of the matrix: collapsed, with its cases, tests of some cases, and one test opened in place (htmx fragment). */
export default async function (ctx: Context, session: Session | null, opts: { params: { suite: string } }) {
    const M = await ctx.fns.ft.model({});
    const suite = M.suites.find(s => s.id === opts.params.suite);
    if (!suite) return new Response("no such suite", { status: 404 });
    const q = session?.url?.searchParams;
    const html = await ctx.fns.matrix.suiteBody({ model: M, suite, open: q?.get("open") === "1", cases: (q?.get("cases") ?? "").split(",").filter(Boolean), test: q?.get("test") || undefined });
    return new Response(html, { headers: { "content-type": "text/html; charset=utf-8" } });
}
