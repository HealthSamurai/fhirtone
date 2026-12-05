import type { CellRecord } from "../../../src/store";

type Model = Awaited<ReturnType<Context["fns"]["ft"]["model"]>>;
type Suite = Model["suites"][number];

/**
 * Render one suite of the matrix as its own `<tbody>`: the suite row (title, version, description,
 * size, chevron) with a heat-map cell per server. Open, a suite package shows one row per case with
 * per-server counts; an open case shows its tests with ✓ / ✗ / – per server. A suite without cases
 * (older runs) shows its tests directly. Chevrons re-fetch this tbody from GET /matrix/:suite?open=1&cases=a,b.
 * @param opts.model Home-page model from ft.model.
 * @param opts.suite Suite row to render.
 * @param opts.open Show the case rows (or test rows). @default false
 * @param opts.cases Case ids whose tests are shown. @default []
 */
export default async function (ctx: Context, _session: Session | null, opts: { model: Model; suite: Suite; open?: boolean; cases?: string[] }): Promise<string> {
    const esc = (s: unknown) => ctx.fns.procs.ui.escape({ text: s });
    const { model: M, suite: su } = opts;
    // Flat: the rate is told by text colour only, no backgrounds.
    const tone = (r: number | null) => r === null ? "text-subtle" : r >= 95 ? "text-pass" : r >= 70 ? "text-partial" : "text-fail";
    const tally = (c?: CellRecord) => ctx.fns.ft.tally({ counts: c?.counts });
    // ▲ / ▼ in points against the previous run of the same suite × server; nothing on the first run.
    const trend = (c?: CellRecord, p?: CellRecord) => {
        if (!c || !p) return "";
        const a = tally(c).rate, b = tally(p).rate;
        const d = a === null || b === null ? (a === b ? 0 : a === null ? -100 : 100) : a - b;
        if (!d) return "";
        const up = d > 0;
        return ` <span title="previous run: ${b === null ? "n/s" : b + "%"}" class="ml-1 ${up ? "text-pass" : "text-fail"}">${up ? "▲" : "▼"}${a === null || b === null ? "" : Math.abs(d)}</span>`;
    };
    const cell = (sv: string) => {
        const c = M.latest[su.id]?.[sv], k = tally(c);
        const body = `<span class="font-medium" title="${c ? `${k.pass} pass, ${k.fail} fail, ${k.na} n/s` : "not run"}">${k.rate === null ? (c ? "n/s" : "—") : k.rate + "%"}</span>${trend(c, M.prev[su.id]?.[sv])}`;
        return `<td class="p-1">${c
            ? `<a href="/cell/${encodeURIComponent(su.id)}/${encodeURIComponent(sv)}" class="block py-3 px-1 text-center hover:underline ${tone(k.rate)}">${body}</a>`
            : `<div class="block py-3 px-1 text-center ${tone(null)}">${body}</div>`}</td>`;
    };
    const open = !!opts.open;
    const n = (x: number, w: string) => `${x} ${w}${x === 1 ? "" : "s"}`;
    const row = `<tr class="border-t border-base-200">
    <td class="py-0 pl-3 pr-3"><button class="flex w-full min-w-0 cursor-pointer items-start gap-2 py-3 text-left" title="${open ? "Collapse" : "Expand"} tests"
      hx-get="/matrix/${encodeURIComponent(su.id)}?open=${open ? 0 : 1}" hx-target="closest tbody" hx-swap="outerHTML"><svg class="mt-1 size-3.5 shrink-0 text-subtle transition ${open ? "" : "-rotate-90"}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m6 9 6 6 6-6"/></svg>
      <span class="min-w-0 flex-1"><span class="block truncate"><span class="font-medium">${esc(su.title)}</span>${su.version ? ` <span class="text-subtle">v${esc(su.version)}</span>` : ""}</span>
      <span class="block text-subtle">${n(su.tests, "test")} · ${esc(su.ran)}${su.about ? " · " + esc(su.about) : ""}</span></span></button></td>
    ${M.servers.map(s => cell(s.id)).join("")}</tr>`;
    return `<tbody data-suite="${esc(su.id)}">${row}${open ? await inside() : ""}</tbody>`;

    async function inside(): Promise<string> {
        const { store } = await ctx.fns.ft.store({});
        const run = await ctx.fns.ft.run({ id: su.runId });
        const plan = run?.plan[su.id] ?? [];
        const status: Record<string, Record<string, string>> = {};   // test → server → status
        await Promise.all(M.servers.map(async s => {
            const c = M.latest[su.id]?.[s.id];
            if (!c) return;
            for (const r of await store.results(c.runId, su.id, s.id)) (status[r.test] ??= {})[s.id] = r.status;
        }));
        if (!su.cases.length) return tests(plan, status, 34);
        const shown = new Set(opts.cases ?? []);
        const href = (ids: Set<string>) => `/matrix/${encodeURIComponent(su.id)}?open=1${ids.size ? "&cases=" + [...ids].sort().map(encodeURIComponent).join(",") : ""}`;
        const out: string[] = [];
        for (const k of su.cases) {
            const mine = plan.filter(t => t.id.startsWith(k.id + "/"));
            const isOpen = shown.has(k.id);
            const next = new Set(shown); isOpen ? next.delete(k.id) : next.add(k.id);
            const cells = M.servers.map(s => {
                const counts: Record<string, number> = {};
                let any = false;
                for (const t of mine) { const st = status[t.id]?.[s.id]; if (st) { any = true; counts[st] = (counts[st] ?? 0) + 1; } }
                const k2 = ctx.fns.ft.tally({ counts: any ? counts : undefined });
                return `<td class="p-1"><div class="truncate whitespace-nowrap px-1 text-center ${tone(any ? k2.rate : null)}">${!any ? "—" : k2.rate === null ? `n/s` : `<span class="font-medium" title="${k2.pass} pass, ${k2.fail} fail">${k2.rate}%</span>`}</div></td>`;
            }).join("");
            out.push(`<tr class="border-t border-base-200">
    <td class="py-0 pl-10 pr-3"><div class="flex h-10 min-w-0 items-center gap-2"><button class="flex size-6 shrink-0 cursor-pointer items-center justify-center rounded hover:bg-surface-2" title="${isOpen ? "Hide" : "Show"} tests"
      hx-get="${href(next)}" hx-target="closest tbody" hx-swap="outerHTML"><svg class="size-3.5 text-subtle transition ${isOpen ? "" : "-rotate-90"}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m6 9 6 6 6-6"/></svg></button>
      <a href="/case/${encodeURIComponent(su.id)}/${encodeURIComponent(k.id)}" class="truncate hover:text-accent hover:underline" title="Open ${esc(k.title)}: tests with their code">${esc(k.title)}</a>
      <a href="/case/${encodeURIComponent(su.id)}/${encodeURIComponent(k.id)}" class="flex h-6 shrink-0 items-center gap-1 rounded px-1.5 text-[12px] text-subtle hover:bg-surface-2 hover:text-accent" title="Tests with their code"><svg class="size-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m16 18 6-6-6-6"/><path d="m8 6-6 6 6 6"/></svg>Code</a>
      <span class="ml-auto shrink-0 text-subtle">${n(k.tests, "test")}</span></div></td>
    ${cells}</tr>`);
            if (isOpen) out.push(tests(mine, status, 58, k.id));
        }
        return out.join("");
    }

    function tests(plan: { id: string; title: string }[], status: Record<string, Record<string, string>>, indent: number, caseId?: string): string {
        const mark: Record<string, string> = {
            pass: `<span class="text-pass" title="pass">✓</span>`,
            fail: `<span class="text-fail" title="fail">✗</span>`,
            error: `<span class="text-fail" title="error">!</span>`,
            unsupported: `<span class="text-subtle" title="not applicable">–</span>`,
            skip: `<span class="text-subtle" title="skipped">–</span>`,
        };
        return plan.map(t => {
            const m = /^((?:\[[^\]]+\]\s*)+)(.*)$/.exec(t.title);
            const section = m ? [...m[1]!.matchAll(/\[([^\]]+)\]/g)].map(x => x[1]).join(" ") : "";
            const title = m ? m[2] : t.title;
            return `<tr class="border-t border-base-200">
    <td class="py-0 pr-3" style="padding-left:${indent}px"><div class="border-l-2 border-base-300 py-2 pl-4">${section ? `<span class="mr-1.5 text-subtle">${esc(section)}</span>` : ""}${caseId ? `<a class="hover:text-accent hover:underline" title="Open the test with its code" href="/case/${encodeURIComponent(su.id)}/${encodeURIComponent(caseId)}?open=${encodeURIComponent(t.id)}#${encodeURIComponent(t.id)}">${esc(title)}</a>` : esc(title)}</div></td>
    ${M.servers.map(s => {
        const st = status[t.id]?.[s.id];
        const inner = st ? mark[st] ?? esc(st) : `<span class="text-subtle">·</span>`;
        return `<td class="text-center">${st ? `<a href="/cell/${encodeURIComponent(su.id)}/${encodeURIComponent(s.id)}#${encodeURIComponent(t.id)}">${inner}</a>` : inner}</td>`;
    }).join("")}</tr>`;
        }).join("");
    }
}
