/**
 * A 14px test outcome mark (web/DESIGN.md "Status marks"): pass, fail, error, unsupported, skip, or "none" for not run.
 * @param opts.status Test status; anything else draws the "not run" dot.
 * @param opts.label Tooltip and accessible label. @default the status
 */
export default function (ctx: Context, _session: Session | null, opts: { status?: string; label?: string }): string {
    const esc = (s: unknown) => ctx.fns.procs.ui.escape({ text: s });
    const s = opts.status ?? "none";
    const shapes: Record<string, string> = {
        pass: `<circle cx="7" cy="7" r="7" fill="var(--color-pass)"/><path d="M4.2 7.3l1.9 1.9 3.8-4" stroke="#fff" stroke-width="1.6" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`,
        fail: `<circle cx="7" cy="7" r="7" fill="var(--color-fail)"/><path d="M4.9 4.9l4.2 4.2M9.1 4.9l-4.2 4.2" stroke="#fff" stroke-width="1.6" stroke-linecap="round"/>`,
        error: `<circle cx="7" cy="7" r="6.2" fill="none" stroke="var(--color-fail)" stroke-width="1.5"/><path d="M7 3.9v3.6" stroke="var(--color-fail)" stroke-width="1.6" stroke-linecap="round"/><circle cx="7" cy="9.8" r=".9" fill="var(--color-fail)"/>`,
        unsupported: `<circle cx="7" cy="7" r="6.2" fill="none" stroke="var(--color-na)" stroke-width="1.5" stroke-dasharray="2.4 2"/>`,
        skip: `<circle cx="7" cy="7" r="6.2" fill="none" stroke="var(--color-na)" stroke-width="1.5"/><path d="M4.6 9.4l4.8-4.8" stroke="var(--color-na)" stroke-width="1.5" stroke-linecap="round"/>`,
        none: `<circle cx="7" cy="7" r="2" fill="var(--color-ink-faint)"/>`,
    };
    const label = opts.label ?? (s === "none" ? "not run" : s === "unsupported" ? "not applicable" : s);
    return `<svg class="inline-block size-3.5 shrink-0 align-[-2px]" viewBox="0 0 14 14" role="img" aria-label="${esc(label)}"><title>${esc(label)}</title>${shapes[s] ?? shapes.none}</svg>`;
}
