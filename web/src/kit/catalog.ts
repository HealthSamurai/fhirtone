/**
 * Render the component catalogue: every kit component with live examples, as described in web/DESIGN.md.
 */
export default async function (ctx: Context, _session: Session | null, _opts: {}): Promise<string> {
    const kit = ctx.fns.kit;
    const demo = (name: string, html: string) => `<div class="grid grid-cols-[180px_1fr] items-start gap-6 border-b border-hairline py-4"><div class="font-mono text-[12px] text-ink-muted">kit.${name}</div><div class="min-w-0">${html}</div></div>`;
    const statuses = ["pass", "fail", "error", "unsupported", "skip", "none"].map(s => `<span class="mr-4 inline-flex items-center gap-1.5 text-[12px] text-ink-muted">${kit.status({ status: s })}${s}</span>`).join("");
    const code = await kit.code({ file: "cases/crud.ts", from: 12, links: `<a class="hover:text-accent" href="https://hl7.org/fhir/R4/http.html#read">read ↗</a>`, code: `read: {\n  title: "[read] GET returns the resource",\n  async test(ctx) {\n    const p = ctx.ok(await ctx.server.create(ctx.gen.patient()));\n    ctx.match(await ctx.server.read("Patient", p.id), { status: 200, body: { id: p.id } });\n  },\n}` });
    const json = await kit.highlight({ lang: "json", code: JSON.stringify({ resourceType: "Bundle", type: "history", entry: [{ fullUrl: "urn:uuid:1", resource: { resourceType: "Parameters" } }] }, null, 2) });
    return kit.header({ title: "Components", crumbs: kit.crumbs({ items: [{ label: "fhirtone" }, { label: "Design system" }] }), meta: `Linear on white · htmx + procs + Bun · <span class="font-mono">web/DESIGN.md</span>` })
        + demo("status", statuses)
        + demo("rate", [kit.rate({ pass: 99, fail: 1 }), kit.rate({ pass: 80, fail: 20 }), kit.rate({ pass: 3, fail: 9 }), kit.rate({ pass: 0, fail: 0, na: 4 }), kit.rate({ pass: 0, fail: 0, run: false })].join(`<span class="mx-3 text-ink-faint">·</span>`))
        + demo("chip", ["neutral", "accent", "pass", "fail", "partial"].map(t => kit.chip({ text: t, tone: t as any })).join(" ") + " " + kit.chip({ text: "rest-hook", mono: true }))
        + demo("button", [kit.button({ label: "Run suite", variant: "primary" }), kit.button({ label: "Expand all" }), kit.button({ label: "Spec ↗", variant: "ghost" })].join(" "))
        + demo("crumbs", kit.crumbs({ items: [{ label: "Results", href: "/" }, { label: "FHIR Core R4", href: "/" }, { label: "crud" }] }))
        + demo("row", kit.row({ lead: kit.status({ status: "pass" }), title: "GET returns the resource", meta: "12 ms", trail: kit.chip({ text: "read", mono: true }) }) + kit.row({ lead: kit.status({ status: "fail" }), title: "$status returns a searchset Bundle", meta: "aidbox", trail: kit.rate({ pass: 11, fail: 1 }) }))
        + demo("disclosure", kit.disclosure({ summary: `${kit.status({ status: "fail" })}<span class="text-ink">Open me</span>`, body: `<div class="text-[12px] text-ink-muted">Details open in place; with <span class="font-mono">src</span> they load with htmx on first open.</div>` }))
        + demo("exchange", await kit.exchange({ exchange: { method: "POST", url: "http://localhost:18080/fhir/Subscription", status: 201, ms: 18, reqBody: `{"resourceType":"Subscription","status":"requested"}`, resBody: `{"resourceType":"Subscription","id":"8ab5","status":"requested"}` } }) + await kit.exchange({ exchange: { method: "POST", url: "http://host.docker.internal:5123/r/7e2b", status: 500, ms: 0, note: "incoming" } }))
        + demo("data", await kit.data({ id: "demo", entries: [["view", { resourceType: "ViewDefinition", resource: "Patient", select: [{ column: [{ name: "id", path: "id" }] }] }], ["expect", [{ id: "pt1" }, { id: "pt2" }]]] }))
        + demo("code", code)
        + demo("highlight", `<div class="kit-code overflow-hidden rounded-lg border border-hairline">${json}</div>`)
        + demo("props", kit.props({ items: [{ label: "Suite", value: "subscriptions-backport 1.0.0" }, { label: "Spec", value: `<span class="font-mono text-[12px]">http://hl7.org/fhir/uv/subscriptions-backport</span>` }, { label: "Servers", value: "aidbox, candle" }] }))
        + demo("section", kit.section({ title: "Failing", count: 1, body: kit.row({ lead: kit.status({ status: "fail" }), title: "status-operation" }) }))
        + demo("empty", kit.empty({ title: "No results yet", hint: `Run <span class="font-mono">fhirtone run</span> to fill the matrix.` }));
}
