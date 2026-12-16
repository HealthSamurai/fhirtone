/** GET / — the results matrix. `?open=a,b` expands those suites, `?fold=g` folds those groups, `&cases=c&test=t` opens cases and one test in place (a shareable link). */
export default async function (ctx: Context, session: Session | null, _opts: {}) {
    const list = (k: string) => (session?.url?.searchParams.get(k) ?? "").split(",").filter(Boolean);
    return { title: "fhirtone · Results", main: await ctx.fns.home.page({ open: list("open"), fold: list("fold"), cases: list("cases"), test: session?.url?.searchParams.get("test") || undefined }) };
}
