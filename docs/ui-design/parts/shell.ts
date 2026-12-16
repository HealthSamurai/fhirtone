// The app header every variant shares: brand, tabs, New run.
export default function (ctx: Context, d: types.wireframer.Scope, opts: { caption: string; title: string; lead?: string; right?: string; body: string }): string {
  const ui = ctx.fns.procs.ui;
  const head = `<header class="flex items-center gap-4 border-b border-base-300 bg-base-100 px-6 h-12" data-widget-id="${d.id}.header">
    <span class="flex items-center gap-2 font-semibold"><span class="size-2 rounded-full bg-success"></span>fhirtone</span>
    ${ui.tabs({ current: "results", items: [{ value: "results", label: "Results", href: "#" }, { value: "runs", label: "Runs", href: "#", count: 41 }, { value: "suites", label: "Suites", href: "#" }, { value: "servers", label: "Servers", href: "#" }] })}
    <div class="ml-auto flex items-center gap-2">${ui.button({ label: "New run", tone: "primary" as any, href: "#" })}</div>
  </header>`;
  const main = `<main class="bg-white px-10 py-8" data-widget-id="${d.id}.main">${ui.page({ page: d.id, title: opts.title, lead: opts.lead, right: opts.right, main: `<div class="mt-8 space-y-8">${opts.body}</div>` })}</main>`;
  return d.board({ title: opts.caption, body: `<div data-theme="light" class="text-sm text-base-content">${head}${main}</div>` });
}
