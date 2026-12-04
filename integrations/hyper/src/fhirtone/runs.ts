/**
 * Lists the saved runs of a fhirtone project, newest first: id, status, suites × servers and result counts
 *
 * Use to find a run id for fhirtone.results, fhirtone.show and the fhirtone.runView page. Reads the project's
 * result store; starts no server.
 * @param opts.project Absolute folder of a fhirtone project; omit for the default (fhirtone.where).
 * @param opts.limit Most runs to return. @default 20 @minimum 1 @maximum 500
 */
export default async function (ctx: Context, _session: Session | null, opts: {
    /** Absolute folder of a fhirtone project; omit for the default (fhirtone.where). */
    project?: string;
    /** Most runs to return. @default 20 @minimum 1 @maximum 500 */
    limit?: number;
}): Promise<types.fhirtone.RunSummary[]> {
    const limit = Math.min(Math.max(Math.floor(Number(opts.limit ?? 20)) || 20, 1), 500);
    return (await ctx.fns.fhirtone.cliJson({ args: ["runs", "--limit", String(limit)], project: opts.project })) as types.fhirtone.RunSummary[];
}
