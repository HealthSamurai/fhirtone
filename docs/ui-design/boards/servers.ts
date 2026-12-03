/** Variant B — Servers first: a ranked card per server with per-suite bars and its top deviations. */
export default async function (ctx: Context, d: types.wireframer.Scope): Promise<string> {
  const ui = ctx.fns.procs.ui;
  const D = d.parts.data({}) as any;
  const total = (sid: string) => D.suites.reduce((a: any, su: any) => { const n = D.sum(D.cells[su.id][sid]); return { pass: a.pass + n.pass, fail: a.fail + n.fail, uns: a.uns + n.unsupported }; }, { pass: 0, fail: 0, uns: 0 });
  const ranked = [...D.servers].map((s: any) => ({ ...s, t: total(s.id) })).map((s: any) => ({ ...s, r: Math.round(100 * s.t.pass / Math.max(1, s.t.pass + s.t.fail)) })).sort((a: any, b: any) => b.r - a.r);
  const card = (s: any, i: number) => {
    const bars = D.suites.filter((su: any) => D.cells[su.id][s.id]).map((su: any) => { const r = D.rate(D.cells[su.id][s.id]);
      return r === null ? `<div class="flex justify-between text-xs text-subtle"><span>${su.title}</span><span>not supported</span></div>` : ui.progress({ value: r, label: su.title, tone: r >= 95 ? "success" : r >= 70 ? "warning" : "danger" }); }).join("");
    const top = D.findings.filter((f: any) => f.servers.includes(s.id)).slice(0, 2).map((f: any) => `<li class="truncate">✗ ${f.title}</li>`).join("") || `<li class="text-subtle">No deviations in tested suites</li>`;
    return `<div class="rounded-xl border border-base-300 bg-base-100 p-4 shadow-xs" data-widget-id="servers.card.${s.id}">
      <div class="flex items-start justify-between"><div><div class="text-xs text-subtle">#${i + 1}</div><div class="text-base font-semibold">${s.title}</div><div class="text-xs text-subtle">${s.version}</div></div>
      <div class="text-right"><div class="text-2xl font-semibold ${s.r >= 90 ? "text-success" : s.r >= 75 ? "text-amber-600" : "text-error"}">${s.r}%</div><div class="text-xs text-subtle">${s.t.pass} pass · ${s.t.fail} fail · ${s.t.uns} n/s</div></div></div>
      <div class="mt-3 space-y-2">${bars}</div>
      <ul class="mt-3 space-y-1 border-t border-base-300 pt-3 text-xs text-error">${top}</ul>
      <div class="mt-3 flex gap-2">${ui.button({ label: "Open server", size: "sm" as any, href: "#" })}${ui.button({ label: "Re-run", size: "sm" as any, tone: "ghost", href: "#" })}</div></div>`;
  };
  const filters = ui.toolbar({ left: ui.segmented({ items: [{ label: "All suites", value: "all" }, { label: "FHIR core", value: "core" }, { label: "SQL on FHIR", value: "sof" }], value: "core" }), right: `<span class="text-xs text-subtle">Rate = pass / (pass + fail); unsupported excluded</span>` });
  return d.parts.shell({ caption: "B · Servers first", title: "Servers under test", lead: D.lastRun, body: filters + `<div class="grid grid-cols-3 gap-4">${ranked.map(card).join("")}</div>` });
}
