import type { Counts } from "../../../src/store";

/**
 * Summarise a cell's counts: passes, failures (fail + error), not applicable (unsupported + skip)
 * and the pass rate in % over decided tests; rate is null when nothing was decided.
 * @param opts.counts Status counts of one suite × server cell; undefined when not run.
 */
export default function (_ctx: Context, _session: Session | null, opts: { counts?: Counts }): { pass: number; fail: number; na: number; rate: number | null } {
    const c = opts.counts;
    const pass = c?.pass ?? 0, fail = (c?.fail ?? 0) + (c?.error ?? 0), na = (c?.unsupported ?? 0) + (c?.skip ?? 0);
    return { pass, fail, na, rate: pass + fail ? Math.round((100 * pass) / (pass + fail)) : null };
}
