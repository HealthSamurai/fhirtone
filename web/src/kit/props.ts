/**
 * A key → value list: labels left in label style, values right.
 * @param opts.items Label text and value HTML.
 */
export default function (ctx: Context, _session: Session | null, opts: { items: { label: string; value: string }[] }): string {
    const esc = (s: unknown) => ctx.fns.procs.ui.escape({ text: s });
    return `<dl class="grid grid-cols-[minmax(110px,max-content)_1fr] gap-x-6 gap-y-1.5">${opts.items.map(i => `<dt class="text-[12px] leading-5 text-ink-subtle">${esc(i.label)}</dt><dd class="min-w-0 text-[13px] text-ink">${i.value}</dd>`).join("")}</dl>`;
}
