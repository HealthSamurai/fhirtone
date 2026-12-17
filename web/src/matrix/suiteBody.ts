import type { CellRecord } from "../../../src/store";

type Model = Awaited<ReturnType<Context["fns"]["ft"]["model"]>>;
type Suite = Model["suites"][number];

/**
 * Render one suite of the matrix as its own `<tbody>` (design board 01 "Matrix first — black and white"): the suite
 * row (chevron, title + version, description, "N tests · date") with one pass-rate per server in shades of grey and
 * ▲/▼ against the previous run. Open, it lists its cases (or, without cases, its tests); an open case lists its tests
 * with ✓ / ✗ / ! / – per server, preceded by the case's spec quotes (ft.caseDef) and a "Helpers" line (ft.suiteFns,
 * each opening its code in a popover); an open test shows its detail (case.testBody) in place under its row, full width.
 * A closed row has no body in the HTML: every chevron (and a percent) re-fetches this tbody from
 * GET /matrix/:suite?open=1&cases=a,b&test=<id>, which pushes the matching home URL (?open=…&cases=…&test=…).
 * With `group` the suite row stands in for a group of one suite: thick rule, bigger title, the group's spec label.
 * @param opts.model Home-page model from ft.model.
 * @param opts.suite Suite row to render.
 * @param opts.open Show the case rows (or test rows). @default false
 * @param opts.cases Case ids whose tests are shown. @default []
 * @param opts.test Test id whose detail is open under its row.
 * @param opts.group Render the suite row as its group's row (a group with exactly one suite): its spec label and whether a group precedes it.
 */
export default async function (ctx: Context, _session: Session | null, opts: { model: Model; suite: Suite; open?: boolean; cases?: string[]; test?: string; group?: { spec?: string; first: boolean } }): Promise<string> {
    const esc = (s: unknown) => ctx.fns.procs.ui.escape({ text: s });
    const { model: M, suite: su } = opts;
    const open = !!opts.open;
    const shown = new Set(opts.cases ?? []);
    const n = (k: number, w: string) => `${k} ${w}${k === 1 ? "" : "s"}`;
    // The worse the rate, the darker and bolder: ≥95 % faint, 70–94 % muted, <70 % black bold.
    const tone = (r: number | null) => r === null ? "text-ink-subtle" : r >= 95 ? "text-ink-faint" : r >= 70 ? "text-ink-muted" : "font-bold text-ink";
    const tally = (c?: CellRecord) => ctx.fns.ft.tally({ counts: c?.counts });
    // ▲ / ▼ in points against the previous run of the same suite × server; nothing on the first run.
    const trend = (c?: CellRecord, p?: CellRecord) => {
        if (!c || !p) return "";
        const a = tally(c).rate, b = tally(p).rate;
        const d = a === null || b === null ? (a === b ? 0 : a === null ? -100 : 100) : a - b;
        if (!d) return "";
        const up = d > 0;
        return `<span title="vs previous run: ${b === null ? "n/s" : b + "%"}" class="ml-1 align-middle text-[11px] font-semibold ${up ? "text-ink-faint" : "text-ink"}">${up ? "▲" : "▼"}${a === null || b === null ? "" : Math.abs(d)}</span>`;
    };
    const chev = (isOpen: boolean, size = "size-4") => `<svg class="ft-chev ${size} shrink-0 text-ink-subtle ${isOpen ? "" : "-rotate-90"}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="m6 9 6 6 6-6"/></svg>`;
    const href = (o: { open: boolean; cases?: Set<string>; test?: string }) => {
        const q = [`open=${o.open ? 1 : 0}`];
        if (o.open && o.cases?.size) q.push("cases=" + [...o.cases].sort().map(encodeURIComponent).join(","));
        if (o.open && o.test) q.push("test=" + encodeURIComponent(o.test));
        return `/matrix/${encodeURIComponent(su.id)}?${q.join("&")}`;
    };
    const swap = (url: string) => `hx-get="${esc(url)}" hx-target="closest tbody" hx-swap="outerHTML"`;

    const cell = (sv: string, big = false) => {
        const c = M.latest[su.id]?.[sv], k = tally(c);
        const text = k.rate === null ? (c ? "n/s" : "—") : k.rate + "%";
        const tip = c ? `${k.pass} pass, ${k.fail} fail, ${k.na} not applicable` : "not run";
        const inner = `<span class="${big ? "text-[18px] font-bold" : "text-[15px] font-semibold"} tabular-nums" title="${tip}">${text}</span>${trend(c, M.prev[su.id]?.[sv])}`;
        return `<td class="${big ? "px-2 pb-2 pt-6 align-top" : "px-2 py-3 align-middle"} text-center">${c
            ? `<a href="/?open=${encodeURIComponent(su.id)}" class="cursor-pointer hover:underline ${tone(k.rate)}" ${swap(href({ open: true, cases: shown, test: opts.test }))}>${inner}</a>`
            : `<span class="${tone(null)}">${inner}</span>`}</td>`;
    };
    const g = opts.group;
    const row = g ? `<tr class="${g.first ? "" : "border-t-2 border-ink"}">
    <td class="pb-2 pl-0 pr-3 pt-6 align-top"><button class="flex w-full min-w-0 cursor-pointer items-start gap-2 text-left" title="${open ? "Collapse" : "Expand"} tests" ${swap(href({ open: !open, cases: shown, test: opts.test }))}><span class="mt-1 grid size-5 shrink-0 place-items-center">${chev(open)}</span>
      <span class="min-w-0 flex-1"><span class="flex flex-wrap items-baseline gap-1.5"><span class="text-[18px] font-bold text-ink">${esc(su.title)}</span>${su.version ? `<span class="text-[13px] text-ink-subtle">v${esc(su.version)}</span>` : ""}${g.spec ? `<span class="text-[13px] text-ink-subtle">· ${esc(g.spec)}</span>` : ""}</span>
      ${su.about ? `<span class="block text-[12px] leading-4 text-ink-subtle">${esc(su.about)}</span>` : ""}
      <span class="block text-[11px] leading-4 text-ink-subtle">${n(su.tests, "test")} · ${esc(su.ran)}</span></span></button></td>
    ${M.servers.map(s => cell(s.id, true)).join("")}</tr>` : `<tr class="border-t border-ink/50">
    <td class="pb-3 pl-0 pr-3 pt-4 align-top"><button class="flex w-full min-w-0 cursor-pointer items-start gap-2 text-left" title="${open ? "Collapse" : "Expand"} tests" ${swap(href({ open: !open, cases: shown, test: opts.test }))}><span class="mt-0.5 grid size-5 shrink-0 place-items-center">${chev(open)}</span>
      <span class="min-w-0 flex-1"><span class="flex items-baseline gap-1.5"><span class="text-[15px] font-bold text-ink">${esc(su.title)}</span>${su.version ? `<span class="text-[12px] text-ink-subtle">v${esc(su.version)}</span>` : ""}</span>
      ${su.about ? `<span class="block text-[12px] leading-4 text-ink-subtle">${esc(su.about)}</span>` : ""}
      <span class="block text-[11px] leading-4 text-ink-subtle">${n(su.tests, "test")} · ${esc(su.ran)}</span></span></button></td>
    ${M.servers.map(s => cell(s.id)).join("")}</tr>`;
    return `<tbody data-suite="${esc(su.id)}">${row}${open ? await inside() : ""}</tbody>`;

    async function inside(): Promise<string> {
        const run = await ctx.fns.ft.run({ id: su.runId });
        const plan = run?.plan[su.id] ?? [];
        const res = await ctx.fns.ft.statuses({ model: M, suite: su.id });
        if (!su.cases.length) return tests(plan, res);
        const out: string[] = [];
        // The suite's helpers (suite.ts, defineFns) the tests call as ctx.fns.<name>: each opens its code in a popover.
        let helpers: string | undefined;
        const helpersLine = async () => helpers ??= await (async () => {
            const fns = await ctx.fns.ft.suiteFns({ suite: su.id });
            if (!fns.length) return "";
            const chips = await Promise.all(fns.map(async h => {
                const id = `fn-${(su.id + "-" + h.name).replace(/[^\w-]/g, "_")}`;
                const close = `<button type="button" popovertarget="${id}" popovertargetaction="hide" class="text-ink-subtle hover:text-ink" aria-label="Close">✕</button>`;
                return `<button type="button" popovertarget="${id}" class="inline-flex h-5 items-center rounded bg-accent/10 px-1.5 font-mono text-[11px] font-medium text-accent hover:bg-accent/15" title="${esc(h.doc || "Show the helper")}">${esc(h.name)}</button>`
                    + `<div popover id="${id}" class="kit-popover">${await ctx.fns.kit.code({ code: h.code, from: h.from, file: h.file, links: close })}</div>`;
            }));
            return `<div class="mt-2 flex flex-wrap items-center gap-1.5"><span class="mr-1 text-[11px] font-medium text-ink-subtle">Helpers</span>${chips.join("")}</div>`;
        })();
        for (const k of su.cases) {
            const mine = plan.filter(t => t.case === k.id || t.id.startsWith(k.id + "/"));
            if (!mine.length) continue;                                   // a case without tests in the last run
            const isOpen = shown.has(k.id);
            const next = new Set(shown); isOpen ? next.delete(k.id) : next.add(k.id);
            const cells = M.servers.map(s => {
                const counts: Record<string, number> = {};
                let any = false;
                for (const t of mine) { const st = res[t.id]?.[s.id]?.status; if (st) { any = true; counts[st] = (counts[st] ?? 0) + 1; } }
                const k2 = ctx.fns.ft.tally({ counts: any ? counts : undefined });
                return `<td class="px-2 text-center text-[13px] tabular-nums ${tone(any ? k2.rate : null)}"${any ? ` title="${k2.pass} pass, ${k2.fail} fail, ${k2.na} not applicable"` : ""}>${!any ? "—" : k2.rate === null ? "n/s" : k2.rate + "%"}</td>`;
            }).join("");
            out.push(`<tr class="border-t border-hairline">
    <td class="py-0 pl-0 pr-3"><div class="flex min-h-10 min-w-0 items-center gap-2 py-1.5"><button class="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left" title="${isOpen ? "Hide" : "Show"} tests" ${swap(href({ open: true, cases: next, test: opts.test }))}><span class="grid size-5 shrink-0 place-items-center">${chev(isOpen, "size-3.5")}</span><span class="min-w-0 truncate font-normal text-ink">${esc(k.title)}</span></button>
      <span class="shrink-0 text-[12px] text-ink-subtle">${n(mine.length, "test")}</span></div></td>
    ${cells}</tr>`);
            if (!isOpen) continue;
            // What the spec page says this case covers, in its own words, and the helpers its tests can call.
            const file = (mine[0] as { file?: string } | undefined)?.file;
            const cdef = file ? await ctx.fns.ft.caseDef({ suite: su.id, file }) : null;
            const spec = (mine.find(t => (t as { spec?: string }).spec) as { spec?: string } | undefined)?.spec?.replace(/#.*$/, "");
            const quote = cdef?.quote.length ? await ctx.fns.kit.quotes({ quotes: cdef.quote, spec: cdef.spec ?? spec }) : "";
            const extra = quote + await helpersLine();
            if (extra) out.push(`<tr data-case="${esc(k.id)}"><td colspan="${M.servers.length + 1}" class="pb-3 pl-7 pr-0">${extra}</td></tr>`);
            out.push(await tests(mine, res));
        }
        return out.join("");
    }

    async function tests(plan: { id: string; title: string }[], res: Record<string, Record<string, { status: string; reason?: string }>>): Promise<string> {
        const mark: Record<string, string> = {
            pass: `<span class="text-[16px] font-bold text-pass">✓</span>`,
            fail: `<span class="text-[16px] font-bold text-fail">✗</span>`,
            error: `<span class="font-bold text-fail">!</span>`,
            unsupported: `<span class="text-ink-subtle">–</span>`,
            skip: `<span class="text-ink-subtle">–</span>`,
        };
        const out: string[] = [];
        // tests in the order of the spec: by the first [x.y.z] section number of the title; tests without one keep file order, last
        const num = (t: { title: string }) => /^\[(\d+(?:\.\d+)*)\]/.exec(t.title)?.[1]?.split(".").map(Number);
        const bySpec = plan.map((t, i) => ({ t, i, n: num(t) })).sort((a, b) => {
            if (!a.n || !b.n) return a.n ? -1 : b.n ? 1 : a.i - b.i;
            for (let k = 0; k < Math.max(a.n.length, b.n.length); k++) { const d = (a.n[k] ?? -1) - (b.n[k] ?? -1); if (d) return d; }
            return a.i - b.i;
        }).map(x => x.t);
        for (const t of bySpec) {
            const m = /^((?:\[[^\]]+\]\s*)+)(.*)$/.exec(t.title);
            const section = m ? [...m[1]!.matchAll(/\[([^\]]+)\]/g)].map(x => x[1]).join(" ") : "";
            const title = m ? m[2] : t.title;
            const isOpen = opts.test === t.id;
            out.push(`<tr class="border-t border-hairline" id="${esc(t.id)}">
    <td class="py-0 pl-0 pr-3"><button class="flex w-full cursor-pointer items-start gap-2 py-2 text-left hover:text-accent" title="${isOpen ? "Close" : "Open"} the test" ${swap(href({ open: true, cases: shown, test: isOpen ? undefined : t.id }))}><span class="mt-0.5 grid size-5 shrink-0 place-items-center">${chev(isOpen, "size-3.5")}</span><span class="min-w-0">${section ? `<span class="mr-1.5 font-mono text-[12px] text-ink-subtle">${esc(section)}</span>` : ""}${(t as { level?: string }).level ? `<span class="mr-1.5 font-mono text-[11px] ${(t as { level?: string }).level === "SHALL" ? "font-bold text-ink" : "text-ink-subtle"}">${esc((t as { level?: string }).level)}</span>` : ""}${esc(title)}${((t as { quote?: { text: string }[] }).quote ?? []).map(q => `<span class="mt-0.5 block text-[12px] leading-4 text-ink-subtle">“${esc(q.text)}”</span>`).join("")}</span></button></td>
    ${M.servers.map(s => {
        const r = res[t.id]?.[s.id];
        const label = `${s.title}: ${r?.status ?? "not run"}${r?.reason ? " — " + r.reason : ""}`;
        return `<td class="text-center" title="${esc(label)}">${r ? mark[r.status] ?? esc(r.status) : `<span class="text-ink-faint">–</span>`}</td>`;
    }).join("")}</tr>`);
            if (isOpen) out.push(`<tr data-detail="${esc(t.id)}"><td colspan="${M.servers.length + 1}" class="pb-4 pl-6 pr-0">${await ctx.fns.case.testBody({ suite: su.id, test: t.id })}</td></tr>`);
        }
        return out.join("");
    }
}
