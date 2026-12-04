/**
 * Reads one test of a fhirtone run on one server: status, message, the spec rule, versions and every HTTP request it made
 *
 * Use to explain a failure with evidence: each exchange has method, URL, status and timing, and with body also the
 * headers and bodies (credential headers masked, bodies cut at 20 KB). Fixture setup calls are included and marked
 * in note; the cleanup DELETEs after the case are not. With previous, the same test in the newest earlier run that
 * has it is added for comparison. Throws for an unknown run, server or test.
 * @param opts.test Test selector suite#case/test, e.g. fhir-r4#crud/read.
 * @param opts.server Server id, e.g. hapi.
 * @param opts.run Run id; omit for the newest finished run.
 * @param opts.body Include request and response headers and bodies. @default false
 * @param opts.previous Add the same test from the newest earlier run that has it. @default false
 * @param opts.project Absolute folder of a fhirtone project; omit for the default (fhirtone.where).
 */
export default async function (ctx: Context, _session: Session | null, opts: {
    /** Test selector suite#case/test, e.g. fhir-r4#crud/read. */
    test: string;
    /** Server id, e.g. hapi. */
    server: string;
    /** Run id; omit for the newest finished run. */
    run?: string;
    /** Include request and response headers and bodies. @default false */
    body?: boolean;
    /** Add the same test from the newest earlier run that has it. @default false */
    previous?: boolean;
    /** Absolute folder of a fhirtone project; omit for the default (fhirtone.where). */
    project?: string;
}): Promise<types.fhirtone.TestDetail> {
    if (!/^[^#\s]+#\S+$/.test(String(opts.test ?? ""))) throw new TypeError(`fhirtone.show: test must be suite#case/test, got ${JSON.stringify(opts.test)}`);
    if (!opts.server) throw new TypeError("fhirtone.show: server is required");
    const args = ["show", opts.test, "--server", opts.server, "--run", opts.run || "latest"];
    if (opts.body) args.push("--body");
    if (opts.previous) args.push("--previous");
    return (await ctx.fns.fhirtone.cliJson({ args, project: opts.project })) as types.fhirtone.TestDetail;
}
