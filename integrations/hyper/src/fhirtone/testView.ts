/**
 * Shows one test of a fhirtone run on one server as a page: status, message, the spec rule, versions, and every HTTP request and response it made
 *
 * Use to look at the evidence of a failure together with a person:
 * canvas.show({ fn: "fhirtone.testView", params: { project, run, test: "fhir-r4#crud/read", server: "hapi" } }).
 * Headers and bodies of each exchange open on click (credential headers masked, bodies cut at 20 KB by fhirtone);
 * fixture setup calls are marked, cleanup DELETEs after the case are not recorded here.
 * @view
 * @param opts.test Test selector suite#case/test, e.g. fhir-r4#crud/read.
 * @param opts.server Server id, e.g. hapi.
 * @param opts.run Run id; omit for the newest finished run.
 * @param opts.project Absolute folder of a fhirtone project; omit for the default (fhirtone.where).
 */
export default async function (ctx: Context, _session: Session | null, opts: {
    /** Test selector suite#case/test, e.g. fhir-r4#crud/read. */
    test: string;
    /** Server id, e.g. hapi. */
    server: string;
    /** Run id; omit for the newest finished run. */
    run?: string;
    /** Absolute folder of a fhirtone project; omit for the default (fhirtone.where). */
    project?: string;
}): Promise<string> {
    const w = ctx.fns.w;
    const esc = (v: unknown) => w.escape({ text: v });
    let where: Awaited<ReturnType<typeof ctx.fns.fhirtone.where>>;
    let t: types.fhirtone.TestDetail;
    try {
        where = await ctx.fns.fhirtone.where({ project: opts.project });
        t = await ctx.fns.fhirtone.show({ project: where.project, test: opts.test, server: opts.server, run: opts.run, body: true });
    } catch (e) {
        return w.page({ page: "fhirtone-test", title: String(opts.test ?? "Test"), body: w.empty({ title: "Test result not available", icon: "warning", hint: (e as Error).message, tone: "danger" }) });
    }
    const project = where.project;
    const tones: Record<string, types.w.Tone> = { pass: "success", fail: "danger", error: "warning", unsupported: "neutral", skip: "neutral" };
    const home = ctx.fns.rpc.url({ fn: "fhirtone.page", params: { project } });
    const runPage = ctx.fns.rpc.url({ fn: "fhirtone.runView", params: { project, run: t.run } });
    const rule = t.rule && ctx.fns.w.safeUrl({ url: t.rule });
    const facts = w.keyValue({ cols: 2, items: [
        { key: "Status", html: w.badge({ text: t.status, tone: tones[t.status] ?? "neutral" }) },
        { key: "Rule", html: rule ? `<a href="${esc(rule)}" target="_blank" rel="noopener">${esc(t.rule)}</a>${t.anchors.length ? ` [${esc(t.anchors.join(", "))}]` : ""}` : "—" },
        { key: "Server", value: `${t.server}${t.serverVersion ? ` · ${t.serverVersion}` : ""}` },
        { key: "Suite", value: `${t.suite}${t.suiteVersion ? ` ${t.suiteVersion}` : ""}` },
        { key: "Run", html: `<a href="${esc(runPage)}"><code>${esc(t.run)}</code></a>` },
        { key: "Time", value: `${t.ms} ms` },
    ] });
    const why = t.message ?? t.reason;
    const whyBlock = why ? w.card({ title: t.message ? "Message" : "Reason", icon: "info", tone: t.status === "fail" ? "danger" : undefined, body: `<pre class="whitespace-pre-wrap text-sm">${esc(why)}</pre>` }) : "";

    const pretty = (text?: string) => {
        if (!text) return "";
        try { return JSON.stringify(JSON.parse(text), null, 2); } catch { return text; }
    };
    const headers = (h?: Record<string, string>) => h && Object.keys(h).length ? Object.entries(h).map(([k, v]) => `${k}: ${v}`).join("\n") : "";
    const block = (label: string, text: string) => text ? `<div class="mt-2"><div class="text-xs text-subtle">${label}</div><pre class="whitespace-pre-wrap break-all text-xs max-h-96 overflow-auto">${esc(text)}</pre></div>` : "";
    const SHOWN = 40;
    const rows = t.exchanges.map((x, i) => {
        const path = (() => { try { const u = new URL(x.url); return u.pathname + u.search; } catch { return x.url; } })();
        const status = x.status !== undefined ? w.badge({ text: x.status, tone: x.status >= 500 ? "danger" : x.status >= 400 ? "warning" : "success" }) : w.badge({ text: "no response", tone: "danger" });
        const detail = i < SHOWN
            ? `<details><summary class="cursor-pointer"><code>${esc(x.method)} ${esc(path)}</code></summary>` +
              block("Request headers", headers(x.reqHeaders)) + block("Request body", pretty(x.reqBody)) +
              block("Response headers", headers(x.resHeaders)) + block("Response body", pretty(x.resBody)) + (x.error ? block("Error", x.error) : "") + `</details>`
            : `<code>${esc(x.method)} ${esc(path)}</code>`;
        return { n: i + 1, request: { html: detail }, status: { html: status }, ms: x.ms, note: x.note ?? "" };
    });
    const exchanges = w.table({ rows, columns: [{ key: "n", label: "#" }, { key: "request", label: "Request" }, { key: "status", label: "Status" }, { key: "ms", label: "ms" }, { key: "note", label: "From" }], empty: "No HTTP calls: the test did not reach the server" });
    const more = t.exchanges.length > SHOWN ? `<p class="text-xs text-subtle">Headers and bodies are shown for the first ${SHOWN} of ${t.exchanges.length} calls; fhirtone.show({ body: true }) has all of them.</p>` : "";
    return w.page({
        page: "fhirtone-test", title: `${t.suite}#${t.test}`, lead: t.title ? esc(t.title) : undefined,
        crumbs: w.crumbs({ items: [{ label: "fhirtone", href: home }, { label: t.run, href: runPage }, { label: `${t.test} · ${t.server}` }], plain: true }),
        body: [facts, whyBlock, w.card({ title: `HTTP · ${t.exchanges.length}`, icon: "arrows-left-right", body: exchanges + more, flush: true })].join(""),
    });
}
