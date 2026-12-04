/**
 * Shows a fhirtone project as a page: its suites with test counts and its saved runs with status and counts, each run linking to its results page
 *
 * Use as the entry page of the fhirtone plugin (the app menu opens it) or to show a person what a project can run and
 * what ran: canvas.show({ fn: "fhirtone.page", params: { project } }). Reads the suites and the result store through
 * the CLI; starts no server.
 * @view
 * @param opts.project Absolute folder of a fhirtone project; omit for the default (fhirtone.where).
 */
export default async function (ctx: Context, _session: Session | null, opts: {
    /** Absolute folder of a fhirtone project; omit for the default (fhirtone.where). */
    project?: string;
}): Promise<string> {
    const w = ctx.fns.w;
    const esc = (v: unknown) => w.escape({ text: v });
    const page = (lead: string, body: string) => w.page({ page: "fhirtone", title: "fhirtone", lead, body });
    let where: Awaited<ReturnType<typeof ctx.fns.fhirtone.where>>;
    try { where = await ctx.fns.fhirtone.where({ project: opts.project }); }
    catch (e) { return page("FHIR conformance suites, runs and HTTP evidence.", w.empty({ title: "No fhirtone project", icon: "test-tube", hint: (e as Error).message, tone: "danger" })); }
    const project = where.project;
    const [runs, catalog] = await Promise.allSettled([ctx.fns.fhirtone.runs({ project, limit: 30 }), ctx.fns.fhirtone.suites({ project })]);
    const tone = (s: string) => s === "done" ? "success" : s === "failed" ? "danger" : s === "running" ? "info" : "neutral";
    const counts = (c: Record<string, number>) => {
        const order: Array<[string, types.w.Tone]> = [["pass", "success"], ["fail", "danger"], ["error", "warning"], ["unsupported", "neutral"], ["skip", "neutral"]];
        return order.filter(([k]) => c[k]).map(([k, t]) => w.badge({ text: `${c[k]} ${k}`, tone: t })).join(" ") || "—";
    };
    const failed = (r: PromiseSettledResult<unknown>) => r.status === "rejected" ? String((r.reason as Error)?.message ?? r.reason) : "";

    const suitesBody = catalog.status === "fulfilled" && catalog.value.kind === "list"
        ? w.table({
            rows: catalog.value.suites.map(s => ({
                suite: { html: `<code>${esc(s.id)}</code>` }, title: s.title ?? "", version: s.version ?? "", tests: s.tests || "", spec: s.spec ?? "",
                cases: { html: s.cases.map(c => `<code>${esc(c.selector)}</code>`).join(" ") },
            })),
            columns: [{ key: "suite", label: "Suite" }, { key: "title", label: "Title" }, { key: "version", label: "Version" }, { key: "tests", label: "Tests" }, { key: "cases", label: "Cases" }, { key: "spec", label: "Spec" }],
            empty: "No suites in this project",
        })
        : w.empty({ title: "Suites could not be read", icon: "warning", hint: failed(catalog), tone: "danger" });

    const runsBody = runs.status === "fulfilled"
        ? w.table({
            rows: runs.value.map(r => ({
                run: { html: `<a href="${esc(ctx.fns.rpc.url({ fn: "fhirtone.runView", params: { project, run: r.id } }))}"><code>${esc(r.id)}</code></a>` },
                status: { html: w.badge({ text: r.status, tone: tone(r.status) }) },
                what: `${r.suites.join(", ")} × ${r.servers.join(", ")}`,
                results: { html: r.error ? esc(r.error) : counts(r.counts) },
            })),
            columns: [{ key: "run", label: "Run" }, { key: "status", label: "Status" }, { key: "what", label: "Suites × servers" }, { key: "results", label: "Results" }],
            empty: "No runs yet",
        })
        : w.empty({ title: "Runs could not be read", icon: "warning", hint: failed(runs), tone: "danger" });

    const lead = `Project <code>${esc(project)}</code>${where.config ? "" : " (no fhirtone.config.ts)"} · CLI <code>${esc(where.cli.join(" "))}</code>`;
    const hint = `<p class="text-sm text-subtle">Start a run: <code>fhirtone run &lt;suite&gt; --server &lt;id&gt;</code> in the project, or ask the agent (fhirtone.run). Tests write data: run them only on servers whose data can be lost.</p>`;
    return page(lead, [w.card({ title: "Runs", icon: "list-checks", body: runsBody, flush: true }), w.card({ title: "Suites", icon: "test-tube", body: suitesBody, flush: true }), hint].join(""));
}
