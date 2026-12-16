import { reportJson } from "../../../src/ui/privacy";

/**
 * Render one suite × server cell: every test of its newest run with status, failure message
 * and the HTTP calls it made (secrets redacted). Failing tests come first and are expanded.
 * @param opts.suite Suite id.
 * @param opts.server Server id.
 */
export default async function (ctx: Context, _session: Session | null, opts: { suite: string; server: string }): Promise<string> {
    const ui = ctx.fns.procs.ui;
    const esc = (s: unknown) => ui.escape({ text: s });
    const M = await ctx.fns.ft.model({});
    const c = M.latest[opts.suite]?.[opts.server];
    const su = M.suites.find(s => s.id === opts.suite);
    const sv = M.servers.find(s => s.id === opts.server);
    if (!c || !su || !sv) return ui.page({ page: "cell", title: "Not found", lead: "No results for this suite and server.", main: "" });
    const run = await ctx.fns.ft.run({ id: c.runId });
    const plan = new Map((run?.plan[opts.suite] ?? []).map(t => [t.id, t]));
    const safe = (x: unknown) => JSON.parse(reportJson(x));
    const results = (run?.results ?? []).filter(r => r.suite === opts.suite && r.server === opts.server).map(safe);
    const order: Record<string, number> = { fail: 0, error: 1, pass: 2, unsupported: 3, skip: 4 };
    results.sort((a: any, b: any) => (order[a.status] ?? 9) - (order[b.status] ?? 9));
    const tone: Record<string, string> = { pass: "text-success", fail: "text-error", error: "text-error", unsupported: "text-subtle", skip: "text-subtle" };
    const mark: Record<string, string> = { pass: "✓", fail: "✗", error: "!", unsupported: "–", skip: "–" };
    const body = (label: string, s?: string) => s ? `<details class="mt-1"><summary class="cursor-pointer text-xs text-subtle">${label}</summary><pre class="mt-1 rounded bg-base-200 p-2 text-[11px] whitespace-pre-wrap">${esc(pretty(s))}</pre></details>` : "";
    const exchange = (x: any) => `<div class="border-t border-base-200 py-2">
      <div class="font-mono text-xs"><span class="font-semibold">${esc(x.method)}</span> ${esc(x.url)} → <span class="${(x.status ?? 0) >= 400 || x.error ? "text-error" : "text-success"} font-semibold">${esc(x.status ?? x.error ?? "?")}</span> <span class="text-subtle">${esc(x.ms)} ms${x.note ? " · " + esc(x.note) : ""}</span></div>
      <div class="flex gap-4">${body("request body", x.reqBody)}${body("response body", x.resBody)}</div></div>`;
    // A call of a suite helper (ctx.fns.<name>) heads the HTTP calls it made; calls outside any helper stay as they are.
    const step = (st: any, xs: any[]) => `<div class="border-t border-base-200 py-2">
      <div class="font-mono text-xs"><span class="font-semibold text-accent">ctx.fns.${esc(st.name)}</span>(${esc(st.args.replace(/^\[|\]$/g, "").slice(0, 300))}) <span class="${st.error ? "text-error" : "text-subtle"}">${st.error ? "throws " + esc(st.error) : ""} ${esc(st.ms)} ms</span></div>
      ${st.result ? body("result", st.result) : ""}<div class="pl-4">${xs.map(exchange).join("")}</div></div>`;
    const calls = (r: any) => {
        const xs: any[] = r.exchanges ?? [], steps: any[] = r.steps ?? [];
        if (!xs.length && !steps.length) return `<div class="py-2 text-xs text-subtle">no HTTP calls recorded</div>`;
        const out: string[] = [], shown = new Set<number>();
        for (const x of xs) {
            if (x.step === undefined) { out.push(exchange(x)); continue; }
            if (shown.has(x.step)) continue;
            shown.add(x.step);
            out.push(step(steps[x.step] ?? { name: "?", args: "", ms: 0 }, xs.filter(y => y.step === x.step)));
        }
        steps.forEach((st, i) => { if (!shown.has(i)) out.push(step(st, [])); });
        return out.join("");
    };
    const item = (r: any) => {
        const t = plan.get(r.test);
        const bad = r.status === "fail" || r.status === "error";
        return `<details id="${esc(r.test)}" class="border-t border-base-300 px-4 py-2" ${bad ? "open" : ""}>
      <summary class="flex cursor-pointer items-baseline gap-3"><span class="w-4 text-center text-base font-bold ${tone[r.status] ?? ""}">${mark[r.status] ?? "?"}</span><span class="flex-1">${esc(t?.title ?? r.test)}</span><span class="text-xs text-subtle">${esc(r.status)}${r.reason ? " · " + esc(r.reason) : ""} · ${esc(r.ms)} ms</span></summary>
      <div class="pl-7">${r.message ? `<pre class="mt-2 overflow-auto rounded bg-error/10 p-2 text-xs whitespace-pre-wrap text-error">${esc(r.message.split(/\n\s+at /)[0])}</pre>` : ""}
      ${calls(r)}</div></details>`;
    };
    // The suite's helpers (suite.ts, defineFns) on top: each opens its source in a popover, like the fixtures on the test page.
    const fns = await ctx.fns.ft.suiteFns({ suite: opts.suite });
    const helpers = fns.length ? `<div class="mt-4 flex flex-wrap items-center gap-1.5"><span class="mr-1 text-[11px] font-medium text-ink-subtle">Helpers</span>${(await Promise.all(fns.map(async h => {
        const id = `fn-${h.name.replace(/[^\w-]/g, "_")}`;
        const close = `<button type="button" popovertarget="${id}" popovertargetaction="hide" class="text-ink-subtle hover:text-ink" aria-label="Close">✕</button>`;
        return `<button type="button" popovertarget="${id}" class="inline-flex h-5 items-center rounded bg-accent/10 px-1.5 font-mono text-[11px] font-medium text-accent hover:bg-accent/15" title="${esc(h.doc || "Show the helper")}">${esc(h.name)}</button>`
            + `<div popover id="${id}" class="kit-popover">${await ctx.fns.kit.code({ code: h.code, from: h.from, file: h.file, links: close })}</div>`;
    }))).join("")}</div>` : "";
    const k = ctx.fns.ft.tally({ counts: c.counts });
    const lead = `${esc(sv.title)} ${esc(sv.version)} · ${k.pass} passed · ${k.fail} failed · ${k.na} not applicable · run ${esc(c.runId)}`;
    return ui.page({ page: "cell", title: `${su.title} · ${sv.title}`, lead: `<a class="underline" href="/">← Results</a> · ${lead}`,
        main: `${helpers}<div class="mt-5 border-t border-hairline bg-white">${results.map(item).join("")}</div>` });
}

function pretty(s: string): string {
    try { return JSON.stringify(JSON.parse(s), null, 2); } catch { return s; }
}
