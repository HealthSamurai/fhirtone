/**
 * A labelled group of rows: title, count and right-side controls on a hairline, then the body.
 * @param opts.title Section title.
 * @param opts.count Number shown after the title.
 * @param opts.right HTML on the right of the title line.
 * @param opts.body HTML of the rows.
 */
export default function (ctx: Context, _session: Session | null, opts: { title: string; count?: number; right?: string; body: string }): string {
    const esc = (s: unknown) => ctx.fns.procs.ui.escape({ text: s });
    return `<section class="mt-6 first:mt-0"><div class="flex h-8 items-center gap-2 border-b border-hairline px-2"><h2 class="text-[13px] font-semibold text-ink">${esc(opts.title)}</h2>${opts.count != null ? `<span class="text-[12px] text-ink-subtle">${opts.count}</span>` : ""}${opts.right ? `<div class="ml-auto flex items-center gap-2">${opts.right}</div>` : ""}</div>${opts.body}</section>`;
}
