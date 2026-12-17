/**
 * Render the home page (design board 01 "Matrix first — black and white"): "Last run" heading, the suites × servers
 * matrix grouped into FHIR Core, other specs and fhirtone checks — each group with a chevron that folds it and its
 * own pooled pass rate per server (a group of one suite shows just that suite's row in its place) — suites that
 * expand into cases and tests, and the legend as plain grey text. Only rows open in the URL have bodies; the rest load
 * with htmx (GET /matrix/:suite) when opened.
 * @param opts.open Suite ids whose tests are expanded. @default []
 * @param opts.fold Group ids folded (their suites hidden). @default []
 * @param opts.cases Case ids shown open inside the open suites (a shared link). @default []
 * @param opts.test Test id shown open in place (a shared link).
 */
export default async function (ctx: Context, _session: Session | null, opts: { open?: string[]; fold?: string[]; cases?: string[]; test?: string }): Promise<string> {
    const ui = ctx.fns.procs.ui;
    const esc = (s: unknown) => ui.escape({ text: s });
    const M = await ctx.fns.ft.model({});
    if (!M.servers.length) return ui.page({ page: "home", title: "No results yet", lead: "Run <code>bun src/cli.ts run</code> to fill the matrix.", main: "" });
    const open = new Set(opts.open ?? []);
    const fold = new Set(opts.fold ?? []);
    const tone = (r: number | null) => r === null ? "text-ink-subtle" : r >= 95 ? "text-ink-faint" : r >= 70 ? "text-ink-muted" : "font-bold text-ink";
    // A link to this page with one group folded or unfolded; the open suites stay open.
    const foldHref = (id: string) => {
        const next = new Set(fold); next.has(id) ? next.delete(id) : next.add(id);
        const q = [open.size ? "open=" + [...open].map(encodeURIComponent).join(",") : "", next.size ? "fold=" + [...next].map(encodeURIComponent).join(",") : ""].filter(Boolean);
        return "/" + (q.length ? "?" + q.join("&") : "");
    };
    const head = `<thead><tr class="border-b-2 border-ink"><th class="py-2 pl-0 pr-3 text-left text-[13px] font-normal text-ink-subtle">Suite</th>${M.servers.map(s =>
        `<th class="px-2 py-2 text-center font-normal leading-tight"><div class="truncate text-[13px] font-semibold text-ink" title="${esc(s.title)}">${esc(s.title)}</div><div class="truncate text-[11px] text-ink-subtle">${esc(s.version || "—")}</div></th>`).join("")}</tr></thead>`;
    const bodies: string[] = [];
    for (const [gi, g] of M.groups.entries()) {
        // A group of exactly one suite has no row of its own: the suite row takes its place (it folds by collapsing).
        if (g.suites.length === 1) {
            const su = M.suites.find(s => s.id === g.suites[0]);
            if (su) bodies.push(await ctx.fns.matrix.suiteBody({ model: M, suite: su, open: open.has(su.id), cases: opts.cases, test: opts.test, group: { spec: g.spec, first: gi === 0 } }));
            continue;
        }
        const folded = fold.has(g.id);
        // The group's own percent per server: all its suites' passes and failures pooled.
        const rates = M.servers.map(s => {
            let pass = 0, fail = 0, any = false;
            for (const id of g.suites) {
                const c = M.latest[id]?.[s.id];
                if (!c) continue;
                any = true;
                const k = ctx.fns.ft.tally({ counts: c.counts });
                pass += k.pass; fail += k.fail;
            }
            const r = pass + fail ? Math.round(100 * pass / (pass + fail)) : null;
            return `<td class="px-2 pb-2 pt-6 text-center text-[18px] font-bold tabular-nums ${tone(r)}" title="${pass} pass, ${fail} fail">${r === null ? (any ? "n/s" : "—") : r + "%"}</td>`;
        }).join("");
        bodies.push(`<tbody data-group="${esc(g.id)}"><tr class="${gi ? "border-t-2 border-ink" : ""}"><td class="pb-2 pl-0 pr-3 pt-6"><a href="${esc(foldHref(g.id))}" class="flex items-center gap-2" title="${folded ? "Unfold" : "Fold"} the group"><span class="grid size-5 shrink-0 place-items-center"><svg class="size-4 text-ink-subtle transition ${folded ? "-rotate-90" : ""}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="m6 9 6 6 6-6"/></svg></span><span class="text-[18px] font-bold text-ink">${esc(g.title)}</span>${g.spec ? `<span class="text-[13px] text-ink-subtle">· ${esc(g.spec)}</span>` : ""}</a></td>${rates}</tr></tbody>`);
        if (folded) continue;
        for (const su of M.suites.filter(s => g.suites.includes(s.id))) bodies.push(await ctx.fns.matrix.suiteBody({ model: M, suite: su, open: open.has(su.id), cases: opts.cases, test: opts.test }));
    }
    const table = `<table class="w-full table-fixed text-[13px]"><colgroup><col>${M.servers.map(() => `<col style="width:5.5rem">`).join("")}</colgroup>${head}${bodies.join("")}</table>`;
    const legend = `<div class="mt-8 flex flex-wrap items-center gap-x-6 gap-y-1 text-[12px] text-ink-subtle"><span>≥95%</span><span>70–94%</span><span>&lt;70%</span><span>▲/▼ pts vs previous run</span><span>n/s, – — not applicable (unsupported)</span><span>— not run</span><span class="ml-auto">Click a percent → the suite's cases and tests</span></div>`;
    const lead = [`${M.servers.length} servers`, `${M.groups.length} groups`, `${M.suites.length} suites`, `${M.results.toLocaleString("en-US")} results`, M.fhirtone ? `fhirtone ${M.fhirtone}` : ""].filter(Boolean).join(" · ");
    return `<section data-page="home" class="pt-6"><h1 class="text-[24px] font-bold tracking-[-0.012em] text-ink">Last run · ${esc(M.lastAt)}</h1><div class="mt-1 text-[13px] text-ink-subtle">${esc(lead)}</div><div class="mt-8">${table}${legend}</div></section>`;
}
