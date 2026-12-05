/**
 * The body of one test row on the case page: the test's highlighted source (file:line, spec link) and its newest
 * outcome on every server, with the failure message and a link to the HTTP evidence.
 * @param opts.suite Suite id.
 * @param opts.test Test id.
 */
export default async function (ctx: Context, _session: Session | null, opts: { suite: string; test: string }): Promise<string> {
    const kit = ctx.fns.kit;
    const esc = (s: unknown) => ctx.fns.procs.ui.escape({ text: s });
    const M = await ctx.fns.ft.model({});
    const su = M.suites.find(s => s.id === opts.suite);
    if (!su) return kit.empty({ title: "No such suite" });
    const run = await ctx.fns.ft.run({ id: su.runId });
    const t = run?.plan[su.id]?.find(p => p.id === opts.test);
    if (!t) return kit.empty({ title: "This test is not in the latest run" });
    const src = await ctx.fns.ft.testSource({ suite: su.id, file: t.file, line: t.line });
    const spec = t.spec ? `<a class="hover:text-accent" href="${esc(t.spec)}" target="_blank" rel="noopener">${esc(t.anchors?.[0] ?? "Spec")} ↗</a>` : "";
    const code = src ? await kit.code({ code: src.code, from: src.from, file: t.file, links: spec }) : `<div class="text-[12px] text-ink-subtle">Source not found: <span class="font-mono">${esc(t.file)}</span></div>`;
    const res = await ctx.fns.ft.statuses({ model: M, suite: su.id });
    const outcomes = M.servers.filter(s => M.latest[su.id]?.[s.id]).map(s => {
        const r = res[t.id]?.[s.id];
        const msg = r?.message?.split(/\n\s+at /)[0]?.trim();
        const evidence = r ? `<a class="shrink-0 text-[12px] text-ink-subtle hover:text-accent" href="/cell/${encodeURIComponent(su.id)}/${encodeURIComponent(s.id)}#${encodeURIComponent(t.id)}">Evidence →</a>` : "";
        return `<div class="border-b border-hairline py-1.5 last:border-0"><div class="flex min-h-6 items-center gap-2.5">${kit.status({ status: r?.status })}<span class="w-32 shrink-0 truncate text-ink">${esc(s.title)}</span><span class="min-w-0 flex-1 truncate text-[12px] text-ink-subtle">${esc(r?.status === "pass" ? "" : r?.reason ?? (r ? "" : "not run"))}</span>${evidence}</div>${msg && msg !== r?.reason ? `<pre class="ml-6 mt-1 overflow-auto whitespace-pre-wrap rounded-md bg-fail/5 px-2.5 py-1.5 text-[11.5px] leading-[17px] text-fail">${esc(msg)}</pre>` : ""}</div>`;
    }).join("");
    return `${code}<div class="mt-3"><div class="mb-1 text-[11px] font-medium text-ink-subtle">Outcomes</div>${outcomes}</div>`;
}
