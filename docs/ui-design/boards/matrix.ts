/** Variant A — Matrix first: one heat-map of suites × servers with pass rates; a cell opens the failing tests. */
export default async function (ctx: Context, d: types.wireframer.Scope): Promise<string> {
  const ui = ctx.fns.procs.ui;
  const D = d.parts.data({}) as any;
  const tone = (r: number | null) => r === null ? "text-subtle" : r >= 95 ? "text-success" : r >= 70 ? "text-amber-600" : "text-error";
  // Arrow vs the previous run of the same suite × server: ▲ better, ▼ worse, nothing on the first run.
  const trend = (c: any, p: any) => {
    if (!c || !p) return "";
    const a = D.rate(c), b = D.rate(p);
    const d = a === null || b === null ? (a === b ? 0 : a === null ? -1 : 1) * 100 : a - b;
    if (!d) return "";
    const up = d > 0, txt = a === null || b === null ? "" : Math.abs(d);
    return ` <span title="vs previous run: ${b === null ? "n/s" : b + "%"}" class="ml-1 align-middle text-xs font-semibold ${up ? "text-success" : "text-error"}">${up ? "▲" : "▼"}${txt}</span>`;
  };
  // place of a server in a suite row: 1, 2, 3 by pass rate (ties share a place; servers without a rate get none)
  const medal = (n: number) => `<span class="ml-1 inline-grid size-4 place-items-center rounded-full align-middle text-[10px] font-bold text-white ${["bg-amber-400", "bg-gray-400", "bg-orange-700"][n - 1]}" title="place ${n}">${n}</span>`;
  const placeIn = (rates: (number | null)[], r: number | null) => { if (!r) return 0; const n = [...new Set(rates.filter((x): x is number => !!x))].sort((a, b) => b - a).indexOf(r) + 1; return n <= 3 ? n : 0; };
  // overall place: mean rate over the suites a server ran
  const overall = D.servers.map((s: any) => { const rs = D.suites.map((su: any) => D.rate(D.cells[su.id][s.id])).filter((x: any) => x !== null); return rs.length ? Math.round(rs.reduce((a: number, b: number) => a + b, 0) / rs.length) : null; });
  const head = `<tr><th class="px-3 py-2 text-left font-medium text-subtle">Suite</th>${D.servers.map((s: any, i: number) => { const n = placeIn(overall, overall[i]);
    return `<th class="px-2 py-2 text-center leading-tight" data-widget-id="matrix.place.${s.id}"><div class="truncate font-semibold">${s.title}${n ? medal(n) : ""}</div><div class="text-xs font-normal text-subtle">${s.version} · ${overall[i] === null ? "n/s" : overall[i] + "%"}</div></th>`; }).join("")}</tr>`;
  const n = D.servers.length + 1;
  const cell = (su: any, s: any) => { const c = D.cells[su.id][s.id]; const r = D.rate(c); const k = D.sum(c); const p = D.prev[su.id]?.[s.id];
    const place = placeIn(D.servers.map((x: any) => D.rate(D.cells[su.id][x.id])), r);
    return `<td class="p-1"><a href="#" data-widget-id="matrix.cell.${su.id}.${s.id}" class="block rounded-md px-2 py-2 text-center ${tone(r)}">
      <div class="text-base font-semibold">${r === null ? (c ? "n/s" : "—") : r + "%"}${place ? medal(place) : ""}${trend(c, p)}</div></a></td>`; };
  const open = "fhir-transaction";   // the expanded suite in this mock
  const mark: Record<string, string> = { p: `<span class="text-lg font-bold text-success">✓</span>`, f: `<span class="text-lg font-bold text-error">✗</span>`, u: `<span class="text-subtle">–</span>`, e: `<span class="font-bold text-error">!</span>` };
  const caseRows = (su: any) => (D.cases[su.id] ?? []).map((t: any) => `<tr class="border-t border-base-200 text-sm" data-widget-id="matrix.case.${t.id}">
    <td class="py-0 pl-[40px] pr-3"><div class="py-2"><span class="mr-1.5 font-mono text-xs text-subtle">${t.section}</span>${t.title}</div></td>
    ${D.servers.map((s: any) => `<td class="text-center">${mark[t.st[s.id]] ?? "—"}</td>`).join("")}</tr>`).join("");
  const suiteRow = (su: any) => { const o = su.id === open;
    return `<tr class="border-t border-base-300" data-widget-id="matrix.row.${su.id}">
    <td class="py-2 pl-3 pr-3"><div class="flex items-start gap-2"><button class="mt-0.5 grid size-5 shrink-0 place-items-center text-subtle" title="${o ? "Collapse" : "Expand"} tests" data-widget-id="matrix.toggle.${su.id}"><svg class="size-4 transition ${o ? "" : "-rotate-90"}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m6 9 6 6 6-6"/></svg></button><div class="min-w-0 flex-1"><div class="flex items-baseline gap-1.5"><span class="font-semibold">${su.title}</span><span class="text-xs text-subtle">v${su.version}</span></div>
      <div class="text-xs text-subtle">${su.about}</div>
      <div class="text-[11px] text-subtle">${su.tests} test${su.tests === 1 ? "" : "s"} · ${su.asserts} assert${su.asserts === 1 ? "" : "s"} · ${su.ran}</div></div></div></td>
    ${D.servers.map((s: any) => cell(su, s)).join("")}</tr>${o ? caseRows(su) : ""}`; };
  const rows = D.groups.map((g: any) => `<tr class="border-t border-base-300" data-widget-id="matrix.group.${g.id}"><td colspan="${n}" class="px-3 py-2.5 text-base font-semibold">${g.title} <span class="text-sm font-normal text-subtle">· ${g.spec}</span></td></tr>`
    + D.suites.filter((su: any) => su.group === g.id).map(suiteRow).join("")).join("");
  const matrix = `<div class="border-y border-base-300 bg-white"><table class="w-full table-fixed text-sm" data-widget-id="matrix.table"><colgroup><col class="w-[26rem]">${D.servers.map(() => "<col>").join("")}</colgroup><thead>${head}</thead><tbody>${rows}</tbody></table></div>`;
  const legend = `<div class="flex items-center gap-4 text-xs text-subtle" data-widget-id="matrix.legend"><span class="text-success">≥95%</span><span class="text-amber-600">70–94%</span><span class="text-error">&lt;70%</span><span>${medal(1)}${medal(2)}${medal(3)} place among servers (header: mean over suites)</span><span><b class="text-success">▲</b>/<b class="text-error">▼</b> pts vs previous run</span><span>n/s, – — not applicable (unsupported)</span><span class="ml-auto">Click a cell → failing tests with HTTP evidence</span></div>`;
  return d.parts.shell({ caption: "A · Matrix first", title: `Last run · ${D.lastRun}`, lead: D.lastRunInfo.replace("6 suites", "3 groups · 6 suites"), body: matrix + legend });
}
