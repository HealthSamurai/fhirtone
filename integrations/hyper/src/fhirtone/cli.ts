/**
 * Runs one fhirtone CLI command in a fhirtone project and returns its exit code, stdout and stderr
 *
 * Use for the commands the other fhirtone functions do not wrap: plan, caps, repl, docs, new, init, report — for
 * example { args: ["docs", "testsuite"] } for the test reference, or { args: ["repl", "--server", "hapi",
 * "metadata Patient"] } to ask a server now. It waits until the command ends, so start runs with fhirtone.run.
 * A non-zero exit code is returned, not thrown: fhirtone exits 1 when something failed and 2 for an unknown suite,
 * server, run or test. Runs on this machine, in the project folder (fhirtone.where).
 * @param opts.args Arguments after `fhirtone`, one per element, e.g. ["plan", "fhir-r4#crud"].
 * @param opts.project Absolute folder of a fhirtone project; omit for the default (fhirtone.where).
 * @param opts.env Extra environment variables, e.g. { HAPI_URL: "http://localhost:8080/fhir" } to attach to a running server.
 * @param opts.timeoutMs Stop the command after this long. @default 120000 @minimum 1000 @maximum 900000
 */
export default async function (ctx: Context, _session: Session | null, opts: {
    /** Arguments after `fhirtone`, one per element, e.g. ["plan", "fhir-r4#crud"]. */
    args: string[];
    /** Absolute folder of a fhirtone project; omit for the default (fhirtone.where). */
    project?: string;
    /** Extra environment variables, e.g. { HAPI_URL: "http://localhost:8080/fhir" } to attach to a running server. */
    env?: Record<string, string>;
    /** Stop the command after this long. @default 120000 @minimum 1000 @maximum 900000 */
    timeoutMs?: number;
}): Promise<{ project: string; command: string[]; exitCode: number; stdout: string; stderr: string; timedOut: boolean }> {
    if (!Array.isArray(opts.args) || opts.args.some(a => typeof a !== "string")) throw new TypeError("fhirtone.cli: args must be an array of strings");
    const env = Object.fromEntries(Object.entries(opts.env ?? {}).filter(([k, v]) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(k) && typeof v === "string"));
    const where = await ctx.fns.fhirtone.where({ project: opts.project });
    const command = [...where.cli, ...opts.args];
    const timeoutMs = Math.min(Math.max(Number(opts.timeoutMs ?? 120_000) || 120_000, 1000), 900_000);
    const child = Bun.spawn(command, { cwd: where.project, stdin: "ignore", stdout: "pipe", stderr: "pipe", env: { ...process.env, ...env } });
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; child.kill(); }, timeoutMs);
    const [stdout, stderr, exitCode] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
    clearTimeout(timer);
    return { project: where.project, command, exitCode, stdout, stderr, timedOut };
}
