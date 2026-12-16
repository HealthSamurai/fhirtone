/**
 * GET /matrix/:suite?open=1&cases=a,b&test=<id> — one suite's tbody of the matrix: collapsed, with its cases, tests of
 * some cases, and one test opened in place (htmx fragment). It answers with HX-Push-Url: the home URL of the page it
 * was loaded from (HX-Current-URL) with this suite's part replaced, so the address bar holds a working link and Back
 * restores the previous state.
 */
export default async function (ctx: Context, session: Session | null, opts: { params: { suite: string } }) {
    const M = await ctx.fns.ft.model({});
    const suite = M.suites.find(s => s.id === opts.params.suite);
    if (!suite) return new Response("no such suite", { status: 404 });
    const q = session?.url?.searchParams;
    const open = q?.get("open") === "1";
    const cases = (q?.get("cases") ?? "").split(",").filter(Boolean);
    const test = q?.get("test") || undefined;
    const g = M.groups.find(g => g.suites.includes(suite.id));
    const group = g && g.suites.length === 1 ? { spec: g.spec, first: M.groups[0] === g } : undefined;
    const html = await ctx.fns.matrix.suiteBody({ model: M, suite, open, cases, test, group });
    const headers: Record<string, string> = { "content-type": "text/html; charset=utf-8" };
    // The new home URL: the current one with this suite opened or closed, its cases and its test replaced.
    let cur: URL | undefined;
    try { cur = new URL(session?.req?.headers.get("hx-current-url") ?? ""); } catch { cur = undefined; }
    if (cur && (cur.pathname === "/" || cur.pathname === "")) {
        const list = (k: string) => (cur!.searchParams.get(k) ?? "").split(",").filter(Boolean);
        const mine = new Set(suite.cases.map(k => k.id));
        const openSet = new Set(list("open")); open ? openSet.add(suite.id) : openSet.delete(suite.id);
        const caseList = [...list("cases").filter(c => !mine.has(c)), ...(open ? cases : [])];
        const curTest = cur.searchParams.get("test") || undefined;
        const plan = (await ctx.fns.ft.run({ id: suite.runId }))?.plan[suite.id] ?? [];
        const belongs = (t?: string) => !!t && plan.some(p => p.id === t);
        const nextTest = open && test ? test : curTest && !belongs(curTest) ? curTest : undefined;
        const parts = [
            openSet.size ? "open=" + [...openSet].map(encodeURIComponent).join(",") : "",
            list("fold").length ? "fold=" + list("fold").map(encodeURIComponent).join(",") : "",
            caseList.length ? "cases=" + caseList.map(encodeURIComponent).join(",") : "",
            nextTest ? "test=" + encodeURIComponent(nextTest) : "",
        ].filter(Boolean);
        headers["HX-Push-Url"] = "/" + (parts.length ? "?" + parts.join("&") : "");
    }
    return new Response(html, { headers });
}
