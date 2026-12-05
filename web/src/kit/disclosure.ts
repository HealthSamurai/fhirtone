/**
 * A row that opens in place (<details>). With src, the body is loaded by htmx on first open.
 * @param opts.summary HTML of the row (after the chevron).
 * @param opts.body HTML shown when open.
 * @param opts.src URL of an HTML fragment for the body, fetched once on first open.
 * @param opts.open Start open. @default false
 * @param opts.id Element id, for #links.
 */
export default function (ctx: Context, _session: Session | null, opts: { summary: string; body?: string; src?: string; open?: boolean; id?: string }): string {
    const esc = (s: unknown) => ctx.fns.procs.ui.escape({ text: s });
    const lazy = opts.src && opts.body === undefined;
    return `<details class="kit-disclosure border-b border-hairline"${opts.id ? ` id="${esc(opts.id)}"` : ""}${opts.open ? " open" : ""}${lazy ? ` hx-get="${esc(opts.src)}" hx-trigger="toggle once" hx-target="find [data-body]" hx-swap="innerHTML"` : ""}>
<summary class="flex min-h-8 cursor-pointer select-none items-center gap-2.5 px-2 transition-colors duration-100 hover:bg-surface-1"><svg class="kit-chevron size-3.5 shrink-0 text-ink-faint transition-transform duration-150" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="m9 6 6 6-6 6"/></svg>${opts.summary}</summary>
<div data-body class="pb-4 pl-8 pr-2 pt-1">${opts.body ?? (lazy ? `<div class="py-2 text-[12px] text-ink-faint">Loading…</div>` : "")}</div></details>`;
}
