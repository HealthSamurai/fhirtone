/**
 * Runs a fhirtone command with --json and returns the parsed answer, or throws with fhirtone's own error message
 *
 * Use for read commands that print JSON (runs, results, show, suites, repl) when no dedicated function fits;
 * fhirtone.runs, fhirtone.results, fhirtone.show and fhirtone.suites call it. An answer printed with exit code 1
 * (a search with no match) is returned; an unknown run, suite, server or test (exit 2) throws.
 * @param opts.args Command and arguments without --json, e.g. ["results", "latest", "--status", "fail"].
 * @param opts.project Absolute folder of a fhirtone project; omit for the default (fhirtone.where).
 * @param opts.timeoutMs Stop the command after this long. @default 120000 @minimum 1000 @maximum 900000
 */
export default async function (ctx: Context, _session: Session | null, opts: {
    /** Command and arguments without --json, e.g. ["results", "latest", "--status", "fail"]. */
    args: string[];
    /** Absolute folder of a fhirtone project; omit for the default (fhirtone.where). */
    project?: string;
    /** Stop the command after this long. @default 120000 @minimum 1000 @maximum 900000 */
    timeoutMs?: number;
}): Promise<unknown> {
    const r = await ctx.fns.fhirtone.cli({ args: [...opts.args, "--json"], project: opts.project, timeoutMs: opts.timeoutMs });
    const what = `fhirtone ${opts.args.join(" ")}`;
    if (r.timedOut) throw new Error(`${what}: timed out`);
    const parse = (text: string): unknown => { try { return JSON.parse(text); } catch { return undefined; } };
    const out = r.stdout.trim();
    if (!out) {
        // --json errors are one {"error": "…"} line on stderr, after any progress lines
        const lines = r.stderr.trim().split("\n");
        const last = parse(lines[lines.length - 1] ?? "") as { error?: string } | undefined;
        throw new Error(`${what}: ${last?.error ?? (r.stderr.trim().slice(-1000) || `exit ${r.exitCode}`)}`);
    }
    const value = parse(out);
    if (value === undefined) throw new Error(`${what}: the answer is not JSON: ${out.slice(0, 300)}`);
    return value;
}
