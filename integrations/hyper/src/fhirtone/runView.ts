/**
 * Shows one fhirtone run as a page: status and counts, a suite × server matrix, then the failing and erroring tests with their messages, each linking to its HTTP evidence
 *
 * Use for the page address fhirtone.run returns, or to show a person the outcome of a run:
 * canvas.show({ fn: "fhirtone.runView", params: { project, run } }). Reads the run from the project's result store
 * through the CLI. A run still in progress shows what is stored so far; reload the tab for more.
 * @view
 * @param opts.run Run id; omit for the newest finished run.
 * @param opts.project Absolute folder of a fhirtone project; omit for the default (fhirtone.where).
 */
export default async function (ctx: Context, _session: Session | null, opts: {
    /** Run id; omit for the newest finished run. */
    run?: string;
    /** Absolute folder of a fhirtone project; omit for the default (fhirtone.where). */
    project?: string;
}): Promise<string> {
    const w = ctx.fns.w;
    const esc = (v: unknown) => w.escape({ text: v });
    let where: Awaited<ReturnType<typeof ctx.fns.fhirtone.where>>;
    let set: types.fhirtone.ResultSet;
    try {
        where = await ctx.fns.fhirtone.where({ project: opts.project });
        set = await ctx.fns.fhirtone.results({ project: where.project, run: opts.run });
    } catch (e) {
        return w.page({ page: "fhirtone-run", title: opts.run ? `Run ${opts.run}` : "Latest run",
            body: w.empty({ title: "Run not available", icon: "warning", hint: (e as Error).message + (opts.run ? " A run that has just started appears after its first results." : ""), tone: "danger" }) });
    }
    const project = where.project;
    const home = ctx.fns.rpc.url({ fn: "fhirtone.page", params: { project } });
    const self = ctx.fns.rpc.url({ fn: "fhirtone.runView", params: { project, run: set.run } });
    const testUrl = (r: types.fhirtone.Result) => ctx.fns.rpc.url({ fn: "fhirtone.testView", params: { project, run: set.run, test: `${r.suite}#${r.test}`, server: r.server } });
    const tones: Record<string, types.w.Tone> = { pass: "success", fail: "danger", error: "warning", unsupported: "neutral", skip: "neutral" };
    const badges = (c: Record<string, number>) => (["pass", "fail", "error", "unsupported", "skip"] as const)
        .filter(k => c[k]).map(k => w.badge({ text: `${c[k]} ${k}`, tone: tones[k] })).join(" ") || "—";

    const suites = [...new Set(set.results.map(r => r.suite))];
    const servers = [...new Set(set.results.map(r => r.server))];
    const cell = (suite: string, server: string) => {
        const c: Record<string, number> = {};
        for (const r of set.results) if (r.suite === suite && r.server === server) c[r.status] = (c[r.status] ?? 0) + 1;
        return { html: badges(c) };
    };
    const matrix = w.table({
        rows: suites.map(s => ({ suite: { html: `<code>${esc(s)}</code>` }, ...Object.fromEntries(servers.map(sv => [`sv:${sv}`, cell(s, sv)])) })),
        columns: [{ key: "suite", label: "Suite" }, ...servers.map(sv => ({ key: `sv:${sv}`, label: sv }))],
        empty: "No results stored yet",
    });
    const line = (r: types.fhirtone.Result) => ({
        test: { html: `<a href="${esc(testUrl(r))}"><code>${esc(r.suite)}#${esc(r.test)}</code></a>${r.title ? `<div class="text-xs text-subtle">${esc(r.title)}</div>` : ""}` },
        server: r.server,
        status: { html: w.badge({ text: r.status, tone: tones[r.status] ?? "neutral" }) },
        why: { html: `<span class="text-sm">${esc((r.message ?? r.reason ?? "").split("\n").slice(0, 3).join(" · ").slice(0, 400))}</span>` },
    });
    const columns = [{ key: "test", label: "Test" }, { key: "server", label: "Server" }, { key: "status", label: "Status" }, { key: "why", label: "Why" }];
    const bad = set.results.filter(r => r.status === "fail" || r.status === "error");
    const unsupported = set.results.filter(r => r.status === "unsupported" || r.status === "skip");

    const total = set.results.length;
    const stats = w.stats({ items: [
        { label: "Results", value: total },
        { label: "Pass", value: set.counts.pass ?? 0, tone: "success" },
        { label: "Fail", value: set.counts.fail ?? 0, tone: set.counts.fail ? "danger" : undefined },
        { label: "Error", value: set.counts.error ?? 0, tone: set.counts.error ? "warning" : undefined },
        { label: "Unsupported", value: (set.counts.unsupported ?? 0) + (set.counts.skip ?? 0) },
    ] });
    const lead = `${w.badge({ text: set.status, tone: set.status === "done" ? "success" : set.status === "failed" ? "danger" : "info" })} started ${esc(set.startedAt)}` +
        `${set.status === "running" ? ` · <a href="${esc(self)}" data-canvas-open="replace">reload</a>` : ""}`;
    const body = [
        stats,
        w.card({ title: "Suite × server", icon: "grid-four", body: matrix, flush: true }),
        w.card({ title: `Failures and errors · ${bad.length}`, icon: "x-circle", body: w.table({ rows: bad.map(line), columns, empty: "None: every test that ran passed" }), flush: true }),
        unsupported.length ? `<details class="mt-4"><summary class="cursor-pointer text-sm">Unsupported or skipped · ${unsupported.length}</summary>${w.table({ rows: unsupported.map(line), columns })}</details>` : "",
    ].join("");
    return w.page({ page: "fhirtone-run", title: `Run ${set.run}`, lead, body,
        crumbs: w.crumbs({ items: [{ label: "fhirtone", href: home }, { label: set.run }], plain: true }) });
}
