/** GET /kit — the living catalogue of the fhirtone UI components (web/DESIGN.md). */
export default async function (ctx: Context, _session: Session | null, _opts: {}) {
    return { title: "fhirtone · Components", nav: "/kit", main: await ctx.fns.kit.catalog({}) };
}
