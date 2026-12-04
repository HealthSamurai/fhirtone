/**
 * Reads the results of one fhirtone run — one line per test and server with status, rule and message — filtered by server, status or suite
 *
 * Use after a run to see what failed and why, e.g. { status: ["fail", "error"] }; then fhirtone.show for the HTTP
 * evidence of one test. The answer names the real run id even for the newest run, so pass it on. Throws for an
 * unknown run, server, suite or status.
 * @param opts.run Run id from fhirtone.runs or fhirtone.run; omit for the newest finished run.
 * @param opts.server Only these servers.
 * @param opts.status Only these statuses: pass, fail, error, unsupported, skip.
 * @param opts.suite Only these suites.
 * @param opts.project Absolute folder of a fhirtone project; omit for the default (fhirtone.where).
 */
export default async function (ctx: Context, _session: Session | null, opts: {
    /** Run id from fhirtone.runs or fhirtone.run; omit for the newest finished run. */
    run?: string;
    /** Only these servers. */
    server?: string[];
    /** Only these statuses: pass, fail, error, unsupported, skip. */
    status?: Array<"pass" | "fail" | "error" | "unsupported" | "skip">;
    /** Only these suites. */
    suite?: string[];
    /** Absolute folder of a fhirtone project; omit for the default (fhirtone.where). */
    project?: string;
}): Promise<types.fhirtone.ResultSet> {
    const args = ["results", opts.run || "latest"];
    for (const key of ["server", "status", "suite"] as const) {
        const list = (opts[key] ?? []).map(String).filter(Boolean);
        if (list.length) args.push(`--${key}`, list.join(","));
    }
    return (await ctx.fns.fhirtone.cliJson({ args, project: opts.project })) as types.fhirtone.ResultSet;
}
