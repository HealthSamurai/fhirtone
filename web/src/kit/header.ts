/**
 * Page head: breadcrumb trail, title, one meta line and actions on the right.
 * @param opts.title Page title (text).
 * @param opts.crumbs HTML of kit.crumbs.
 * @param opts.meta HTML of the meta line under the title.
 * @param opts.actions HTML of buttons on the right.
 */
export default function (ctx: Context, _session: Session | null, opts: { title: string; crumbs?: string; meta?: string; actions?: string }): string {
    const esc = (s: unknown) => ctx.fns.procs.ui.escape({ text: s });
    return `<div class="mb-5">${opts.crumbs ? `<div class="mb-2">${opts.crumbs}</div>` : ""}
<div class="flex items-start gap-3"><h1 class="min-w-0 text-[18px] font-semibold leading-[26px] tracking-[-0.012em] text-ink">${esc(opts.title)}</h1>${opts.actions ? `<div class="ml-auto flex shrink-0 gap-2">${opts.actions}</div>` : ""}</div>
${opts.meta ? `<div class="mt-1 flex flex-wrap items-center gap-x-2 text-[12px] leading-5 text-ink-subtle">${opts.meta}</div>` : ""}</div>`;
}
