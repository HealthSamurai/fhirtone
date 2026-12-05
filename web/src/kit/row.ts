/**
 * One dense 32px list row: lead (an icon or status), title, meta, trailing HTML. A link when href is given.
 * @param opts.title Title HTML.
 * @param opts.lead HTML before the title.
 * @param opts.meta Subtle text after the title.
 * @param opts.trail HTML at the right end.
 * @param opts.href Makes the row a link.
 */
export default function (_ctx: Context, _session: Session | null, opts: { title: string; lead?: string; meta?: string; trail?: string; href?: string }): string {
    const inner = `${opts.lead ?? ""}<span class="min-w-0 truncate text-ink">${opts.title}</span>${opts.meta ? `<span class="shrink-0 text-[12px] text-ink-subtle">${opts.meta}</span>` : ""}${opts.trail ? `<span class="ml-auto flex shrink-0 items-center gap-2">${opts.trail}</span>` : ""}`;
    const cls = "flex h-8 items-center gap-2.5 border-b border-hairline px-2 transition-colors duration-100 hover:bg-surface-1";
    return opts.href ? `<a href="${opts.href}" class="${cls}">${inner}</a>` : `<div class="${cls}">${inner}</div>`;
}
