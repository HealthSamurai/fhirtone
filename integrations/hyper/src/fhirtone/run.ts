/**
 * Starts a fhirtone run in the background and returns at once its run id and the address of its results page
 *
 * Use to run suites, cases or single tests against servers without waiting: the run goes on as a background job on
 * this machine and the calling agent gets one message when it ends — end the turn instead of polling. Exit code 1 of
 * that job means some tests failed or errored (read them with fhirtone.results), not that the run broke. Managed
 * servers start in Docker and are removed after the run; env { <ID>_URL } attaches to a running server instead.
 * Tests write data, so use only servers whose data can be lost. The page fills in while the run goes on.
 * @param opts.selectors What to run: suite ids, suite#case or suite#case/test, e.g. ["fhir-r4#crud"].
 * @param opts.servers Server ids (folders under servers/), e.g. ["hapi", "candle"].
 * @param opts.env Extra environment variables for the run, e.g. { HAPI_URL: "http://localhost:8080/fhir" }.
 * @param opts.project Absolute folder of a fhirtone project; omit for the default (fhirtone.where).
 * @param opts.timeoutSec Stop the run after this many seconds. @default 3600 @minimum 60 @maximum 86400
 */
export default async function (ctx: Context, _session: Session | null, opts: {
    /** What to run: suite ids, suite#case or suite#case/test, e.g. ["fhir-r4#crud"]. */
    selectors: string[];
    /** Server ids (folders under servers/), e.g. ["hapi", "candle"]. */
    servers: string[];
    /** Extra environment variables for the run, e.g. { HAPI_URL: "http://localhost:8080/fhir" }. */
    env?: Record<string, string>;
    /** Absolute folder of a fhirtone project; omit for the default (fhirtone.where). */
    project?: string;
    /** Stop the run after this many seconds. @default 3600 @minimum 60 @maximum 86400 */
    timeoutSec?: number;
}): Promise<{ runId: string; jobId: string; project: string; command: string; page: string }> {
    const word = /^[^\s\-'"][^\s'"]*$/;
    if (!Array.isArray(opts.selectors) || !opts.selectors.length || opts.selectors.some(s => typeof s !== "string" || !word.test(s)))
        throw new TypeError(`fhirtone.run: selectors must be suite ids or selectors like fhir-r4#crud, got ${JSON.stringify(opts.selectors)}`);
    if (!Array.isArray(opts.servers) || !opts.servers.length || opts.servers.some(s => typeof s !== "string" || !/^[\w.-]+$/.test(s)))
        throw new TypeError(`fhirtone.run: servers must be server ids like hapi, got ${JSON.stringify(opts.servers)}`);
    const env = Object.fromEntries(Object.entries(opts.env ?? {}).filter(([k, v]) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(k) && typeof v === "string"));
    const where = await ctx.fns.fhirtone.where({ project: opts.project });
    const runId = `${new Date().toISOString().replace(/[:.]/g, "-")}-${crypto.randomUUID().slice(0, 8)}`;
    const quote = (s: string) => `'${s.replaceAll("'", `'\\''`)}'`;
    const command = [...where.cli, "run", ...opts.selectors, "--server", opts.servers.join(","), "--run-id", runId].map(quote).join(" ");
    const page = ctx.fns.rpc.url({ fn: "fhirtone.runView", params: { project: where.project, run: runId } });
    const timeout = Math.min(Math.max(Math.floor(Number(opts.timeoutSec ?? 3600)) || 3600, 60), 86_400);
    const job = await ctx.fns.jobs.start({
        command, cwd: where.project, host: "local", env, timeout,
        title: `fhirtone run ${opts.selectors.join(" ")} × ${opts.servers.join(",")}`,
        prompt: `fhirtone run ${runId} ended. Exit 1 = some tests failed or errored, not a broken run. ` +
            `Read them with fhirtone.results({ project: ${JSON.stringify(where.project)}, run: "${runId}", status: ["fail", "error"] }); page: ${page}`,
    });
    return { runId, jobId: job.id, project: where.project, command, page };
}
