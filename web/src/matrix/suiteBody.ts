import type { CellRecord } from "../../../src/store";

type Model = Awaited<ReturnType<Context["fns"]["ft"]["model"]>>;
type Suite = Model["groups"][number]["suites"][number];

/**
 * Render one suite of the matrix as its own `<tbody>`: the suite row (title, version, description,
 * size, chevron) with a heat-map cell per server, and — when open — one row per test with ✓ / ✗ / – per server.
 * The chevron re-fetches this tbody from GET /matrix/:suite?open=0|1.
 * @param opts.model Home-page model from ft.model.
 * @param opts.suite Suite row to render.
 * @param opts.open Show the test rows. @default false
 */
export default async function (ctx: Context, _session: Session | null, opts: { model: Model; suite: Suite; open?: boolean }): Promise<string> {
    const esc = (s: unknown) => ctx.fns.procs.ui.escape({ text: s });
    const { model: M, suite: su } = opts;
    const tone = (r: number | null) => r === null ? "bg-base-200 text-subtle" : r >= 95 ? "bg-success/15 text-success" : r >= 70 ? "bg-amber-100 text-amber-700" : "bg-error/15 text-error";
    const tally = (c?: CellRecord) => ctx.fns.ft.tally({ counts: c?.counts });
    // ▲ / ▼ in points against the previous run of the same suite × server; nothing on the first run.
    const trend = (c?: CellRecord, p?: CellRecord) => {
        if (!c || !p) return "";
        const a = tally(c).rate, b = tally(p).rate;
        const d = a === null || b === null ? (a === b ? 0 : a === null ? -100 : 100) : a - b;
        if (!d) return "";
        const up = d > 0;
        return ` <span title="previous run: ${b === null ? "n/s" : b + "%"}" class="ml-1 align-middle text-xs font-semibold ${up ? "text-success" : "text-error"}">${up ? "▲" : "▼"}${a === null || b === null ? "" : Math.abs(d)}</span>`;
    };
    const cell = (sv: string) => {
        const c = M.latest[su.id]?.[sv], k = tally(c);
        const body = `<div class="text-base font-semibold">${k.rate === null ? (c ? "n/s" : "—") : k.rate + "%"}${trend(c, M.prev[su.id]?.[sv])}</div>
      <div class="text-[11px] opacity-80">${c ? `${k.pass}✓ ${k.fail ? k.fail + "✗ " : ""}${k.na ? k.na + " n/s" : ""}` : "not run"}</div>`;
        return `<td class="p-1">${c
            ? `<a href="/cell/${encodeURIComponent(su.id)}/${encodeURIComponent(sv)}" class="block rounded-md px-2 py-2 text-center hover:ring-2 hover:ring-base-300 ${tone(k.rate)}">${body}</a>`
            : `<div class="rounded-md px-2 py-2 text-center ${tone(null)}">${body}</div>`}</td>`;
    };
    const open = !!opts.open;
    const n = (x: number, w: string) => `${x} ${w}${x === 1 ? "" : "s"}`;
    const row = `<tr class="border-t border-base-300">
    <td class="py-2 pl-6 pr-3"><div class="flex items-start gap-2"><div class="min-w-0 flex-1">
      <div class="flex items-baseline gap-1.5"><span class="font-semibold">${esc(su.title)}</span>${su.version ? `<span class="text-xs text-subtle">v${esc(su.version)}</span>` : ""}</div>
      ${su.about ? `<div class="text-xs text-subtle">${esc(su.about)}</div>` : ""}
      <div class="text-[11px] text-subtle">${n(su.tests, "test")} · ${esc(su.ran)}</div></div>
      <button class="mt-0.5 grid size-7 shrink-0 cursor-pointer place-items-center rounded-md border border-base-300 text-subtle hover:bg-base-200 ${open ? "bg-base-200" : ""}" title="${open ? "Collapse" : "Expand"} tests"
        hx-get="/matrix/${encodeURIComponent(su.id)}?open=${open ? 0 : 1}" hx-target="closest tbody" hx-swap="outerHTML"><svg class="size-4 transition ${open ? "rotate-180" : ""}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m6 9 6 6 6-6"/></svg></button></div></td>
    ${M.servers.map(s => cell(s.id)).join("")}</tr>`;
    return `<tbody data-suite="${esc(su.id)}">${row}${open ? await cases() : ""}</tbody>`;

    async function cases(): Promise<string> {
        const { store } = await ctx.fns.ft.store({});
        const run = await ctx.fns.ft.run({ id: su.runId });
        const plan = run?.plan[su.id] ?? [];
        const status: Record<string, Record<string, string>> = {};   // test → server → status
        await Promise.all(M.servers.map(async s => {
            const c = M.latest[su.id]?.[s.id];
            if (!c) return;
            for (const r of await store.results(c.runId, su.id, s.id)) (status[r.test] ??= {})[s.id] = r.status;
        }));
        const mark: Record<string, string> = {
            pass: `<span class="text-lg font-bold text-success" title="pass">✓</span>`,
            fail: `<span class="text-lg font-bold text-error" title="fail">✗</span>`,
            error: `<span class="font-bold text-error" title="error">!</span>`,
            unsupported: `<span class="text-subtle" title="not applicable">–</span>`,
            skip: `<span class="text-subtle" title="skipped">–</span>`,
        };
        return plan.map(t => {
            const m = /^((?:\[[^\]]+\]\s*)+)(.*)$/.exec(t.title);
            const section = m ? [...m[1]!.matchAll(/\[([^\]]+)\]/g)].map(x => x[1]).join(" ") : "";
            const title = m ? m[2] : t.title;
            return `<tr class="border-t border-base-200 bg-base-100">
    <td class="py-0 pl-[34px] pr-3"><div class="border-l-2 border-base-300 py-2 pl-4">${section ? `<span class="mr-1.5 font-mono text-xs text-subtle">${esc(section)}</span>` : ""}${esc(title)}</div></td>
    ${M.servers.map(s => {
        const st = status[t.id]?.[s.id];
        const inner = st ? mark[st] ?? esc(st) : `<span class="text-subtle">·</span>`;
        return `<td class="text-center">${st ? `<a href="/cell/${encodeURIComponent(su.id)}/${encodeURIComponent(s.id)}#${encodeURIComponent(t.id)}">${inner}</a>` : inner}</td>`;
    }).join("")}</tr>`;
        }).join("");
    }
}
