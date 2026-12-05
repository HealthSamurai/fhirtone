/**
 * A quiet empty state: one line and an optional hint.
 * @param opts.title What is empty.
 * @param opts.hint HTML of what to do about it.
 */
export default function (ctx: Context, _session: Session | null, opts: { title: string; hint?: string }): string {
    const esc = (s: unknown) => ctx.fns.procs.ui.escape({ text: s });
    return `<div class="py-12 text-center"><div class="text-[13px] font-medium text-ink-muted">${esc(opts.title)}</div>${opts.hint ? `<div class="mt-1 text-[12px] text-ink-subtle">${opts.hint}</div>` : ""}</div>`;
}
