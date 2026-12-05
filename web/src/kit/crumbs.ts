/**
 * A breadcrumb trail, e.g. Results / Suite / Case. The last item is the current page.
 * @param opts.items Labels with an optional href.
 */
export default function (ctx: Context, _session: Session | null, opts: { items: { label: string; href?: string }[] }): string {
    const esc = (s: unknown) => ctx.fns.procs.ui.escape({ text: s });
    return `<nav class="flex min-w-0 items-center gap-1.5 text-[12px] leading-4 text-ink-subtle">${opts.items.map((c, i) =>
        (i ? `<span class="text-ink-faint">/</span>` : "") + (c.href ? `<a class="truncate hover:text-ink" href="${esc(c.href)}">${esc(c.label)}</a>` : `<span class="truncate text-ink-muted">${esc(c.label)}</span>`)).join("")}</nav>`;
}
