/** Variant A in black and white — Matrix first: one heat-map of suites × servers with pass rates; a cell opens the failing tests. */
export default async function (ctx: Context, d: types.wireframer.Scope): Promise<string> {
  const ui = ctx.fns.procs.ui;
  const D = d.parts.data({}) as any;
  const tone = (r: number | null) => r === null ? "text-subtle" : r >= 95 ? "text-gray-400" : r >= 70 ? "text-gray-700" : "text-black font-extrabold";
  // Arrow vs the previous run of the same suite × server: ▲ better, ▼ worse, nothing on the first run.
  const trend = (c: any, p: any) => {
    if (!c || !p) return "";
    const a = D.rate(c), b = D.rate(p);
    const d = a === null || b === null ? (a === b ? 0 : a === null ? -1 : 1) * 100 : a - b;
    if (!d) return "";
    const up = d > 0, txt = a === null || b === null ? "" : Math.abs(d);
    return ` <span title="vs previous run: ${b === null ? "n/s" : b + "%"}" class="ml-1 align-middle text-xs font-semibold ${up ? "text-gray-400" : "text-black"}">${up ? "▲" : "▼"}${txt}</span>`;
  };
  const head = `<tr><th class="py-2 pl-0 pr-3 text-left font-medium text-subtle">Suite</th>${D.servers.map((s: any) => `<th class="px-2 py-2 text-center leading-tight"><div class="truncate font-semibold">${s.title}</div><div class="text-xs font-normal text-subtle">${s.version}</div></th>`).join("")}</tr>`;
  const n = D.servers.length + 1;
  const cell = (su: any, s: any) => { const c = D.cells[su.id][s.id]; const r = D.rate(c); const k = D.sum(c); const p = D.prev[su.id]?.[s.id];
    return `<td class="p-1"><a href="#" data-widget-id="matrixMono.cell.${su.id}.${s.id}" class="block rounded-md px-2 py-2 text-center ${tone(r)}">
      <div class="text-base font-semibold">${r === null ? (c ? "n/s" : "—") : r + "%"}${trend(c, p)}</div>
      </div></a></td>`; };
  const open = "sql-on-fhir";   // the expanded suite in this mock
  // cases of the opened suite; the first test is opened in place (the test page inside the matrix)
  const runCases = [
    { id: "run-reference", section: "run-1", title: "subjectReference over GET runs a stored ViewDefinition", st: { "sof-js": "f" }, opened: true },
    { id: "run-canonical", section: "run-1", title: "subjectCanonical over GET runs a stored ViewDefinition", st: { "sof-js": "p" } },
    { id: "run-inline", section: "run-1", title: "subjectResource over POST runs an inline ViewDefinition", st: { "sof-js": "p" } },
    { id: "run-resource-bundle", section: "run-2", title: "A Bundle in resource is unwrapped into its entries", st: { "sof-js": "p" } },
    { id: "run-sql-syntax-error", section: "run-9", title: "An SQL syntax error in a conformant SQLQuery is 422 invalid", st: { "sof-js": "p" } },
  ];
  const mark: Record<string, string> = { p: `<span class="text-lg font-bold text-green-600">✓</span>`, f: `<span class="text-lg font-bold text-red-600">✗</span>`, u: `<span class="text-subtle">–</span>`, e: `<span class="font-bold text-red-600">!</span>` };
  const caseRows = (su: any) => (su.id === "sql-on-fhir" ? runCases : D.cases[su.id] ?? []).map((t: any) => `<tr class="border-t border-base-200 text-sm" data-widget-id="matrixMono.case.${t.id}">
    <td class="py-0 pl-[28px] pr-3"><div class="flex items-start gap-2 py-2"><svg class="mt-1 size-3.5 shrink-0 text-subtle transition ${t.opened ? "" : "-rotate-90"}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m6 9 6 6 6-6"/></svg><span><span class="mr-1.5 font-mono text-xs text-subtle">${t.section}</span>${t.title}</span></div></td>
    ${D.servers.map((s: any) => `<td class="text-center">${mark[t.st[s.id]] ?? (su.id === "sql-on-fhir" ? `<span class="text-subtle">–</span>` : "—")}</td>`).join("")}</tr>${t.opened ? `<tr data-widget-id="matrixMono.opened.${t.id}"><td colspan="${n}" class="pb-4 pl-[50px] pr-3">${d.parts.testDetail({})}</td></tr>` : ""}`).join("");
  const suiteRow = (su: any) => { const o = su.id === open;
    return `<tr class="border-t border-base-300" data-widget-id="matrixMono.row.${su.id}">
    <td class="py-2 pl-0 pr-3"><div class="flex items-start gap-2"><button class="mt-0.5 grid size-5 shrink-0 place-items-center text-subtle" title="${o ? "Collapse" : "Expand"} tests" data-widget-id="matrixMono.toggle.${su.id}"><svg class="size-4 transition ${o ? "" : "-rotate-90"}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m6 9 6 6 6-6"/></svg></button><div class="min-w-0 flex-1"><div class="flex items-baseline gap-1.5"><span class="font-semibold">${su.title}</span><span class="text-xs text-subtle">v${su.version}</span></div>
      <div class="text-xs text-subtle">${su.about}</div>
      <div class="text-[11px] text-subtle">${su.tests} test${su.tests === 1 ? "" : "s"} · ${su.asserts} assert${su.asserts === 1 ? "" : "s"} · ${su.ran}</div></div></div></td>
    ${D.servers.map((s: any) => cell(su, s)).join("")}</tr>${o ? caseRows(su) : ""}`; };
  // a group heads its suites: bigger, a thick rule above, and its own percent per server (all its suites' tests pooled)
  const groupRate = (g: any, s: any) => { const k = D.suites.filter((su: any) => su.group === g.id).map((su: any) => D.sum(D.cells[su.id][s.id])).reduce((a: any, b: any) => ({ pass: a.pass + b.pass, fail: a.fail + b.fail }), { pass: 0, fail: 0 }); const t = k.pass + k.fail; return t ? Math.round(100 * k.pass / t) : null; };
  const rows = D.groups.map((g: any) => `<tr class="border-t-2 border-gray-900" data-widget-id="matrixMono.group.${g.id}"><td class="pb-2 pl-0 pr-3 pt-5"><span class="flex items-center gap-2"><button class="grid size-5 shrink-0 place-items-center text-subtle" title="Collapse group" data-widget-id="matrixMono.gtoggle.${g.id}"><svg class="size-4 transition" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m6 9 6 6 6-6"/></svg></button><span class="text-lg font-bold">${g.title}</span> <span class="text-sm font-normal text-subtle">· ${g.spec}</span></span></td>${D.servers.map((s: any) => { const r = groupRate(g, s); return `<td class="px-2 pb-2 pt-5 text-center text-lg font-bold ${tone(r)}" data-widget-id="matrixMono.grate.${g.id}.${s.id}">${r === null ? "—" : r + "%"}</td>`; }).join("")}</tr>`
    + D.suites.filter((su: any) => su.group === g.id).map(suiteRow).join("")).join("");
  const matrix = `<div class="border-y border-base-300 bg-white"><table class="w-full table-fixed text-sm" data-widget-id="matrixMono.table"><colgroup><col class="w-[26rem]">${D.servers.map(() => "<col>").join("")}</colgroup><thead>${head}</thead><tbody>${rows}</tbody></table></div>`;
  const legend = `<div class="flex items-center gap-4 text-xs text-subtle" data-widget-id="matrixMono.legend"><span class="text-gray-400">≥95%</span><span class="text-gray-700">70–94%</span><span class="text-black">&lt;70%</span><span><b class="text-gray-400">▲</b>/<b class="text-black">▼</b> pts vs previous run</span><span>n/s, – — not applicable (unsupported)</span><span class="ml-auto">Click a cell → failing tests with HTTP evidence</span></div>`;
  return d.parts.shell({ caption: "A · Matrix first — black and white", title: `Last run · ${D.lastRun}`, lead: D.lastRunInfo.replace("6 suites", "3 groups · 6 suites"), body: matrix + legend });
}
