/** Variant C — Findings first: what deviates from the spec, grouped by rule, with the servers that break it; a compact matrix on the side. */
export default async function (ctx: Context, d: types.wireframer.Scope): Promise<string> {
  const ui = ctx.fns.procs.ui;
  const D = d.parts.data({}) as any;
  const chip = (sid: string) => `<span class="rounded-full border border-error/30 bg-error/10 px-2 py-0.5 text-xs text-error">${D.servers.find((s: any) => s.id === sid).title}</span>`;
  const item = (f: any) => `<li class="border-t border-base-200 py-3 first:border-t-0" data-widget-id="findings.item.${f.id}">
    <div class="flex items-start justify-between gap-4"><div class="min-w-0">
      <div class="text-xs text-subtle">${f.suite} · ${f.section} · <a href="#" class="underline">Spec ↗</a></div>
      <div class="mt-0.5 font-medium">${f.title}</div>
      <div class="mt-1 font-mono text-xs text-subtle">got: ${f.got}</div></div>
      <div class="flex shrink-0 flex-wrap justify-end gap-1">${f.servers.map(chip).join("")}</div></div></li>`;
  const section = (o: { title: string; right?: string; body: string }) => `<section class="border-t border-base-300"><div class="flex items-center justify-between py-3 text-xs font-medium text-subtle"><span>${o.title}</span>${o.right ?? ""}</div><div class="border-t border-base-200">${o.body}</div></section>`;
  const list = section({ title: "Spec deviations · 6 of 31", right: ui.segmented({ items: [{ label: "By rule", value: "rule" }, { label: "By server", value: "server" }, { label: "New since last run", value: "new" }], value: "rule" }), body: `<ul class="list-none">${D.findings.map(item).join("")}</ul>` });
  const mini = D.servers.map((s: any) => { const row = D.suites.map((su: any) => { const r = D.rate(D.cells[su.id][s.id]);
      const cls = r === null ? "bg-base-300" : r >= 95 ? "bg-success" : r >= 70 ? "bg-amber-400" : "bg-error";
      return `<span title="${su.title}: ${r ?? "n/s"}" class="inline-block size-4 rounded-sm ${cls}"></span>`; }).join("");
    return `<div class="flex items-center justify-between gap-2 py-1"><span class="truncate">${s.title}</span><span class="flex gap-1">${row}</span></div>`; }).join("");
  const side = `<div class="space-y-4"><div class="grid grid-cols-2 border-t border-base-300 py-3" data-widget-id="findings.stats"><div><div class="text-xs text-subtle">Deviations</div><div class="text-2xl font-semibold text-error">31</div><div class="text-xs text-subtle">+4 since last run</div></div><div><div class="text-xs text-subtle">Servers</div><div class="text-2xl font-semibold">6</div></div></div>
    ${section({ title: "Suites × servers", body: `<div class="py-3 text-sm" data-widget-id="findings.mini">${mini}<div class="mt-2 text-xs text-subtle">columns: ${D.suites.map((s: any) => s.title).join(" · ")}</div></div>` })}
    ${section({ title: "Last runs", body: `<ul class="list-none py-3 text-xs space-y-1.5" data-widget-id="findings.runs"><li>00:10 fhir-transaction · 6 servers · ${ui.badge({ text: "done", tone: "success" })}</li><li>23:40 hello, fixture-import · medplum · ${ui.badge({ text: "3 failed", tone: "danger" })}</li><li>23:13 fhir-crud · aidbox, hapi · ${ui.badge({ text: "done", tone: "success" })}</li></ul>` })}</div>`;
  const filter = ui.filterBar({ href: "#", q: "", placeholder: "Filter by test, section or server" } as any);
  return d.parts.shell({ caption: "C · Findings first", title: "What breaks the spec", lead: D.lastRun, body: filter + `<div class="grid grid-cols-[1fr_320px] gap-5">${list}${side}</div>` });
}
