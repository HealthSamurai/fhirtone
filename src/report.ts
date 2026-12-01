// Static HTML matrix: rows = suite › file › describe › test, columns = servers.
import type { PlannedTest, Result, RunInfo } from "./types";

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const ICON: Record<string, string> = { pass: "✔", fail: "✘", unsupported: "–", skip: "○", error: "!" };

export function renderMatrix(run: RunInfo, plans: Record<string, PlannedTest[]>, results: Result[]): string {
  const servers = run.servers.map(s => s.id);
  const byKey = new Map(results.map(r => [`${r.suite}|${r.test}|${r.server}`, r]));
  const totals = (suite: string, server: string) => {
    const t = { pass: 0, fail: 0, unsupported: 0, skip: 0, error: 0 } as Record<string, number>;
    for (const p of plans[suite] ?? []) { const r = byKey.get(`${suite}|${p.id}|${server}`); if (r) t[r.status]++; }
    return t;
  };
  const head = `<tr><th class="t">test</th>${run.servers.map(s => `<th>${esc(s.id)}<div class="sub">${esc(s.software?.name ?? "")} ${esc(s.software?.version ?? "")}</div><div class="sub">FHIR ${esc(s.fhirVersion ?? "?")}</div>${s.error ? `<div class="err">${esc(s.error)}</div>` : ""}</th>`).join("")}</tr>`;
  let rows = "";
  for (const suite of run.suites) {
    const sums = servers.map(sv => { const t = totals(suite.id, sv); return `<td class="sum">${t.pass}✔ ${t.fail}✘ ${t.unsupported}– ${t.error}!</td>`; }).join("");
    rows += `<tr class="suite"><td class="t"><b>${esc(suite.id)}</b> <span class="sub">${esc(suite.source.spec)} @ ${esc(suite.source.sha?.slice(0, 7) ?? "no git")}${suite.source.dirty ? " (dirty)" : ""}</span></td>${sums}</tr>`;
    let lastGroup = "";
    for (const p of plans[suite.id] ?? []) {
      const group = [p.file, ...p.path].join(" › ");
      if (group !== lastGroup) { rows += `<tr class="grp"><td class="t" colspan="${servers.length + 1}">${esc(group)}</td></tr>`; lastGroup = group; }
      const cells = servers.map(sv => {
        const r = byKey.get(`${suite.id}|${p.id}|${sv}`);
        if (!r) return `<td class="none">·</td>`;
        const tip = [r.reason, r.message].filter(Boolean).join("\n");
        return `<td class="${r.status}" title="${esc(tip)}">${ICON[r.status]}${r.status === "pass" ? "" : ""}<span class="ms">${r.ms ? r.ms + "ms" : ""}</span>${r.status !== "pass" && tip ? `<details><summary>why</summary><pre>${esc(tip)}</pre></details>` : ""}</td>`;
      }).join("");
      rows += `<tr><td class="t">${esc(p.title).replace(/\[([\w.-]+)\]/g, '<span class="anchor">$1</span>')}</td>${cells}</tr>`;
    }
  }
  return `<!doctype html><meta charset="utf-8"><title>fhirtone matrix ${esc(run.runId)}</title>
<style>
body{font:14px system-ui,sans-serif;margin:20px;color:#222}table{border-collapse:collapse}td,th{border:1px solid #ddd;padding:4px 8px;vertical-align:top}
th{background:#f5f5f5;min-width:120px}.t{text-align:left;max-width:560px}.sub{color:#777;font-size:12px;font-weight:normal}
.suite td{background:#eef5ff}.grp td{background:#fafafa;color:#555;font-size:12px}.sum{font-size:12px;white-space:nowrap}
.pass{background:#e6f6e6;text-align:center}.fail{background:#fde2e2;text-align:center}.unsupported,.skip{background:#f0f0f0;color:#888;text-align:center}.error{background:#fff1cc;text-align:center}
.ms{color:#999;font-size:11px;margin-left:4px}.anchor{background:#eef;border-radius:3px;font-size:11px;padding:0 3px}.needs{color:#999;font-size:11px}
details pre{white-space:pre-wrap;text-align:left;font-size:11px;max-width:360px;margin:2px 0}summary{font-size:11px;color:#666;cursor:pointer}.err{color:#b00;font-size:11px}
</style>
<h2>fhirtone run ${esc(run.runId)}</h2>
<p class="sub">${esc(run.startedAt)} → ${esc(run.finishedAt)} · ✔ pass · ✘ fail · – unsupported (reason in tooltip) · ! error (setup/infrastructure)</p>
<table>${head}${rows}</table>`;
}
