/**
 * Render the home page: "Last run" heading, the suites × servers matrix grouped by spec, and the legend.
 * @param opts.open Suite ids whose tests are expanded. @default []
 */
export default async function (ctx: Context, _session: Session | null, opts: { open?: string[] }): Promise<string> {
    const ui = ctx.fns.procs.ui;
    const esc = (s: unknown) => ui.escape({ text: s });
    const M = await ctx.fns.ft.model({});
    if (!M.servers.length) return ui.page({ page: "home", title: "No results yet", lead: "Run <code>bun src/cli.ts run</code> to fill the matrix.", main: "" });
    const open = new Set(opts.open ?? []);
    const head = `<thead><tr><th class="px-3 py-2 text-left font-medium text-subtle">Suite</th>${M.servers.map(s =>
        `<th class="px-2 py-2 text-center leading-tight"><div class="truncate font-semibold">${esc(s.title)}</div><div class="truncate text-xs font-normal text-subtle">${esc(s.version || "—")}</div></th>`).join("")}</tr></thead>`;
    const bodies: string[] = [];
    for (const g of M.groups) {
        bodies.push(`<tbody><tr class="border-t border-base-300 bg-base-200/60"><td colspan="${M.servers.length + 1}" class="px-3 py-2.5 text-base font-semibold">${esc(g.title)} <span class="text-sm font-normal text-subtle">· ${esc(g.spec)}</span></td></tr></tbody>`);
        for (const su of g.suites) bodies.push(await ctx.fns.matrix.suiteBody({ model: M, suite: su, open: open.has(su.id) }));
    }
    const table = `<div class="overflow-hidden rounded-xl border border-base-300 bg-base-100 shadow-xs"><table class="w-full table-fixed text-sm"><colgroup><col class="w-[26rem]">${M.servers.map(() => "<col>").join("")}</colgroup>${head}${bodies.join("")}</table></div>`;
    const legend = `<div class="flex flex-wrap items-center gap-4 text-xs text-subtle"><span><span class="inline-block size-3 rounded bg-success/20 align-middle"></span> ≥95%</span><span><span class="inline-block size-3 rounded bg-amber-200 align-middle"></span> 70–94%</span><span><span class="inline-block size-3 rounded bg-error/30 align-middle"></span> &lt;70%</span><span><b class="text-success">▲</b>/<b class="text-error">▼</b> points vs previous run</span><span>n/s, – — not applicable (unsupported)</span><span class="ml-auto">Click a cell → failing tests with HTTP evidence</span></div>`;
    const suites = M.groups.reduce((n, g) => n + g.suites.length, 0);
    const lead = [`${M.servers.length} servers`, `${M.groups.length} groups`, `${suites} suites`, `${M.results.toLocaleString("en-US")} results`, M.fhirtone ? `fhirtone ${M.fhirtone}` : ""].filter(Boolean).join(" · ");
    return ui.page({ page: "home", title: `Last run · ${M.lastAt}`, lead: esc(lead), main: `<div class="mt-5 space-y-3">${table}${legend}</div>` });
}
