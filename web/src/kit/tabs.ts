/**
 * Underline tabs for the top bar: the current tab in ink with an accent bar under it.
 * @param opts.items Tabs: label, href and an optional count.
 * @param opts.current href of the current tab.
 */
export default function (ctx: Context, _session: Session | null, opts: { items: { label: string; href: string; count?: number }[]; current?: string }): string {
    const esc = (s: unknown) => ctx.fns.procs.ui.escape({ text: s });
    return `<nav class="flex h-full items-stretch gap-5">${opts.items.map(t => {
        const cur = t.href === opts.current;
        return `<a href="${esc(t.href)}" class="relative flex items-center gap-1.5 text-[13px] ${cur ? "font-medium text-ink" : "text-ink-subtle hover:text-ink"}"${cur ? ` aria-current="page"` : ""}>${esc(t.label)}${t.count != null ? `<span class="text-[12px] text-ink-faint">${t.count}</span>` : ""}${cur ? `<span class="absolute inset-x-0 -bottom-px h-0.5 rounded-full bg-accent"></span>` : ""}</a>`;
    }).join("")}</nav>`;
}
