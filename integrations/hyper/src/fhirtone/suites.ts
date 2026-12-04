/**
 * Lists the fhirtone suites a project can run — every suite with its cases and tests — or finds tests by text
 *
 * Use to pick what to run: each suite, case and test carries a selector for fhirtone.run, with its title, rule link
 * and required features. A query that names a suite (fhir-r4) or a case (fhir-r4#crud) drills into it; other text
 * searches ids, titles, rule links and anchors. Needs no server.
 * @param opts.query Suite id, suite#case, suite#case/test or search text; omit for every suite.
 * @param opts.project Absolute folder of a fhirtone project; omit for the default (fhirtone.where).
 */
export default async function (ctx: Context, _session: Session | null, opts: {
    /** Suite id, suite#case, suite#case/test or search text; omit for every suite. */
    query?: string;
    /** Absolute folder of a fhirtone project; omit for the default (fhirtone.where). */
    project?: string;
}): Promise<types.fhirtone.Catalog> {
    const query = String(opts.query ?? "").trim();
    return (await ctx.fns.fhirtone.cliJson({ args: ["suites", ...(query ? [query] : [])], project: opts.project })) as types.fhirtone.Catalog;
}
