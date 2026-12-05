/**
 * Pass rate as toned text: ≥95 % pass, 70–94 % partial, <70 % fail; "n/s" when nothing was decided, "—" when not run.
 * @param opts.pass Passed tests.
 * @param opts.fail Failed tests (fail + error).
 * @param opts.na Not applicable tests (unsupported + skip). @default 0
 * @param opts.run False when the cell was never run. @default true
 */
export default function (ctx: Context, _session: Session | null, opts: { pass: number; fail: number; na?: number; run?: boolean }): string {
    if (opts.run === false) return `<span class="text-ink-faint">—</span>`;
    const decided = opts.pass + opts.fail;
    const tip = `${opts.pass} pass, ${opts.fail} fail, ${opts.na ?? 0} not applicable`;
    if (!decided) return `<span class="text-na" title="${tip}">n/s</span>`;
    const r = Math.round(100 * opts.pass / decided);
    const tone = r >= 95 ? "text-pass" : r >= 70 ? "text-partial" : "text-fail";
    return `<span class="font-medium tabular-nums ${tone}" title="${tip}">${r}%</span>`;
}
