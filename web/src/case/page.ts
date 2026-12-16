/**
 * Render one case of a suite: a header (trail, title, file, spec, tests) and a row per test with a status mark per
 * server; a row opens in place and loads with htmx the test's metadata, the body of its test function and the servers it failed on.
 * @param opts.suite Suite id.
 * @param opts.case Case id.
 * @param opts.open Test id to show open, its body rendered on the server (links from the matrix).
 */
export default async function (ctx: Context, _session: Session | null, opts: { suite: string; case: string; open?: string }): Promise<string> {
    const kit = ctx.fns.kit;
    const esc = (s: unknown) => ctx.fns.procs.ui.escape({ text: s });
    const M = await ctx.fns.ft.model({});
    const su = M.suites.find(s => s.id === opts.suite);
    const k = su?.cases.find(c => c.id === opts.case);
    if (!su || !k) return kit.header({ title: "Case not found", crumbs: kit.crumbs({ items: [{ label: "Results", href: "/" }] }) }) + kit.empty({ title: "No such case in the latest results" });
    const run = await ctx.fns.ft.run({ id: su.runId });
    const plan = (run?.plan[su.id] ?? []).filter(t => t.case === k.id || t.id.startsWith(k.id + "/"));
    const res = await ctx.fns.ft.statuses({ model: M, suite: su.id });
    const servers = M.servers.filter(s => M.latest[su.id]?.[s.id]);
    const col = "flex w-20 shrink-0 justify-center";

    const head = `<div class="flex h-14 items-end gap-2.5 border-b border-hairline px-2 pb-1.5 text-[11px] font-medium text-ink-subtle"><span class="pl-6">Test</span><span class="ml-auto flex">${servers.map(s => {
        const c: Record<string, number> = {};
        for (const t of plan) { const st = res[t.id]?.[s.id]?.status; if (st) c[st] = (c[st] ?? 0) + 1; }
        const any = Object.keys(c).length > 0;
        const rate = kit.rate({ pass: c.pass ?? 0, fail: (c.fail ?? 0) + (c.error ?? 0), na: (c.unsupported ?? 0) + (c.skip ?? 0), run: any });
        return `<span class="${col} flex-col items-center leading-4"><span class="max-w-full truncate" title="${esc(s.title)} ${esc(s.version)}">${esc(s.title)}</span><span class="text-[12px]">${rate}</span></span>`;
    }).join("")}</span></div>`;

    const opened = plan.some(t => t.id === opts.open) ? await ctx.fns.case.testBody({ suite: su.id, test: opts.open! }) : undefined;
    const rows = plan.map(t => {
        const m = /^((?:\[[^\]]+\]\s*)+)(.*)$/.exec(t.title);
        const section = m ? [...m[1]!.matchAll(/\[([^\]]+)\]/g)].map(x => x[1]).join(" ") : "";
        const summary = `${section ? kit.chip({ text: section, mono: true }) : ""}<span class="min-w-0 flex-1 truncate text-ink" title="${esc(t.title)}">${esc(m ? m[2] : t.title)}</span><span class="ml-auto flex">${servers.map(s => {
            const r = res[t.id]?.[s.id];
            return `<span class="${col}">${kit.status({ status: r?.status, label: `${s.title}: ${r?.status ?? "not run"}${r?.reason ? " — " + r.reason : ""}` })}</span>`;
        }).join("")}</span>`;
        const src = `/case/${encodeURIComponent(su.id)}/${encodeURIComponent(k.id)}/test?id=${encodeURIComponent(t.id)}`;
        return t.id === opts.open ? kit.disclosure({ id: t.id, summary, body: opened, open: true }) : kit.disclosure({ id: t.id, summary, src });
    }).join("");

    const file = plan[0]?.file;
    const cdef = file ? await ctx.fns.ft.caseDef({ suite: su.id, file }) : null;
    const spec = plan.find(t => t.spec)?.spec?.replace(/#.*$/, "");
    const meta = [
        `${plan.length} tests`,
        file ? `<span class="font-mono">${esc(file)}</span>` : "",
        su.spec ? `${esc(su.specLabel || su.spec.canonical)}` : "",
        spec ? `<a class="hover:text-accent" href="${esc(spec)}" target="_blank" rel="noopener">Spec ↗</a>` : "",
        `run ${esc(su.ran)}`,
    ].filter(Boolean).join(`<span class="text-ink-faint">·</span>`);
    const header = kit.header({
        title: k.title,
        crumbs: kit.crumbs({ items: [{ label: "Results", href: "/" }, { label: su.title, href: `/?open=${encodeURIComponent(su.id)}` }, { label: k.id }] }),
        meta,
        actions: kit.button({ label: "Expand all", variant: "ghost", attrs: `onclick="document.querySelectorAll('details.kit-disclosure').forEach(d=>d.open=true)"` }),
    });
    // The suite's helpers (suite.ts, defineFns) the tests call as ctx.fns.<name>: each opens its code in a popover.
    const fns = await ctx.fns.ft.suiteFns({ suite: su.id });
    const helpers = fns.length ? `<div class="flex flex-wrap items-center gap-1.5 border-b border-hairline px-2 py-2"><span class="mr-1 text-[11px] font-medium text-ink-subtle">Helpers</span>${(await Promise.all(fns.map(async h => {
        const id = `fn-${h.name.replace(/[^\w-]/g, "_")}`;
        const close = `<button type="button" popovertarget="${id}" popovertargetaction="hide" class="text-ink-subtle hover:text-ink" aria-label="Close">✕</button>`;
        return `<button type="button" popovertarget="${id}" class="inline-flex h-5 items-center rounded bg-accent/10 px-1.5 font-mono text-[11px] font-medium text-accent hover:bg-accent/15" title="${esc(h.doc || "Show the helper")}">${esc(h.name)}</button>`
            + `<div popover id="${id}" class="kit-popover">${await kit.code({ code: h.code, from: h.from, file: h.file, links: close })}</div>`;
    }))).join("")}</div>` : "";
    // What the spec page says this case covers, in its own words.
    const quote = cdef?.quote ? `<blockquote class="mx-2 my-3 border-l-2 border-accent/40 pl-3 text-[13px] leading-5 text-ink-muted">${esc(cdef.quote)}${spec ? ` <a class="whitespace-nowrap text-[12px] text-accent hover:underline" href="${esc(spec)}" target="_blank" rel="noopener">spec ↗</a>` : ""}</blockquote>` : "";
    return `${header}${quote}${helpers}<div>${head}${rows || kit.empty({ title: "No tests in the last run" })}</div>`;
}
