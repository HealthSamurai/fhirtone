/**
 * Render the home page: "Last run" heading, the suites × servers matrix (a suite expands into its cases), and the legend.
 * @param opts.open Suite ids whose tests are expanded. @default []
 */
export default async function (ctx: Context, _session: Session | null, opts: { open?: string[] }): Promise<string> {
    const ui = ctx.fns.procs.ui;
    const esc = (s: unknown) => ui.escape({ text: s });
    const M = await ctx.fns.ft.model({});
    if (!M.servers.length) return ui.page({ page: "home", title: "No results yet", lead: "Run <code>bun src/cli.ts run</code> to fill the matrix.", main: "" });
    const open = new Set(opts.open ?? []);
    const head = `<thead><tr class="border-b border-hairline"><th class="px-3 py-2 text-left font-normal text-subtle">Suite</th>${M.servers.map(s =>
        `<th class="px-2 py-2 text-center font-normal"><div class="truncate font-medium" title="${esc(s.title)}">${esc(s.title)}</div><div class="truncate text-subtle">${esc(s.version || "—")}</div></th>`).join("")}</tr></thead>`;
    const bodies: string[] = [];
    for (const su of M.suites) bodies.push(await ctx.fns.matrix.suiteBody({ model: M, suite: su, open: open.has(su.id) }));
    const table = `<div class="border-t border-b border-hairline bg-white"><table class="w-full table-fixed text-sm"><colgroup><col class="w-[26rem]">${M.servers.map(() => "<col>").join("")}</colgroup>${head}${bodies.join("")}</table></div>`;
    const legend = `<div class="flex flex-wrap items-center gap-4 text-sm text-subtle"><span><b class="text-pass">●</b> ≥95%</span><span><b class="text-partial">●</b> 70–94%</span><span><b class="text-fail">●</b> &lt;70%</span><span><b class="text-pass">▲</b>/<b class="text-fail">▼</b> points vs previous run</span><span>n/s, – — not applicable (unsupported)</span><span class="ml-auto">Click a cell → failing tests with HTTP evidence</span></div>`;
    const lead = [`${M.servers.length} servers`, `${M.suites.length} suites`, `${M.results.toLocaleString("en-US")} results`, M.fhirtone ? `fhirtone ${M.fhirtone}` : ""].filter(Boolean).join(" · ");
    return ui.page({ page: "home", title: `Last run · ${M.lastAt}`, lead: esc(lead), main: `<div class="mt-5 space-y-3">${table}${legend}</div>` });
}
