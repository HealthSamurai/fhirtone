/**
 * Pass rate in shades of grey, no colour: the worse, the darker and bolder (≥95 % faint, 70–94 % muted, <70 % black bold); "n/s" when nothing was decided, "—" when not run.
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
    const tone = r >= 95 ? "text-ink-faint" : r >= 70 ? "text-ink-muted" : "font-bold text-ink";
    return `<span class="font-medium tabular-nums ${tone}" title="${tip}">${r}%</span>`;
}
