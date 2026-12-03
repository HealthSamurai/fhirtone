/** GET / — the results matrix. `?open=a,b` expands those suites. */
export default async function (ctx: Context, session: Session | null, _opts: {}) {
    const open = (session?.url?.searchParams.get("open") ?? "").split(",").filter(Boolean);
    return { title: "fhirtone · Results", main: await ctx.fns.home.page({ open }) };
}
