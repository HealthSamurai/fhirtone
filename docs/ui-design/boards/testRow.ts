/** An opened test on the case page, redesigned: spec quote first, metadata in one line, code next to the evidence,
 *  results per server in a strip. Numbered notes (①…) mark what changes against the current page. */
export default async function (ctx: Context, d: types.wireframer.Scope): Promise<string> {
  const note = (n: string) => `<span class="ml-1 inline-grid size-5 place-items-center rounded-full bg-amber-400 align-middle text-[11px] font-bold text-white">${n}</span>`;
  const chip = (t: string, tone = "bg-gray-100 text-gray-700") => `<span class="inline-flex h-6 items-center rounded px-2 font-mono text-[12px] ${tone}">${t}</span>`;
  const link = (t: string) => `<span class="inline-flex h-6 items-center rounded px-2 font-mono text-[12px] bg-indigo-50 text-indigo-700 underline decoration-dotted underline-offset-2">${t}</span>`;
  const servers = [
    { t: "sof-js", s: "pass", m: "3 rows, 12 ms" },
    { t: "Aidbox", s: "n/s", m: "no op:sql-run in CapabilityStatement" },
    { t: "HAPI FHIR JPA", s: "—", m: "not run" },
    { t: "Medplum", s: "—", m: "not run" },
    { t: "Microsoft FHIR", s: "—", m: "not run" },
    { t: "fhir-candle", s: "—", m: "not run" },
  ];
  const mark = (s: string) => s === "pass" ? `<span class="grid size-5 place-items-center rounded-full bg-green-600 text-[11px] text-white">✓</span>`
    : s === "fail" ? `<span class="grid size-5 place-items-center rounded-full bg-red-600 text-[11px] text-white">✗</span>`
    : s === "n/s" ? `<span class="size-5 rounded-full border-2 border-dashed border-gray-300"></span>` : `<span class="size-1.5 rounded-full bg-gray-300"></span>`;

  // header row of the case: servers that never ran this case fold into one column
  const head = `<div class="flex h-12 items-end gap-3 border-b border-gray-200 px-3 pb-2 text-[12px] font-medium text-gray-500" data-widget-id="testRow.head">
    <span class="pl-7">Test</span>
    <span class="ml-auto flex items-end gap-6">
      <span class="w-20 text-center leading-4">sof-js<br><span class="text-green-600">100%</span></span>
      <span class="w-20 text-center leading-4">Aidbox<br><span class="text-gray-400">n/s</span></span>
      <span class="w-28 text-center leading-4 text-gray-400">+4 not run ${note("1")}</span>
    </span></div>`;

  const summary = `<div class="flex h-11 items-center gap-3 px-3" data-widget-id="testRow.summary">
    <span class="text-gray-400">⌄</span>${chip("run-1")}
    <span class="text-[15px] text-gray-900">subjectReference over GET runs a stored ViewDefinition</span>
    <span class="ml-auto flex items-center gap-6"><span class="grid w-20 place-items-center">${mark("pass")}</span><span class="grid w-20 place-items-center">${mark("n/s")}</span><span class="w-28"></span></span></div>`;

  // ② the spec first: page › section, the quote, one link
  const spec = `<div class="rounded-lg border border-indigo-100 bg-indigo-50/50 px-4 py-3" data-widget-id="testRow.spec">
    <div class="mb-1 flex items-center gap-2 text-[12px] text-indigo-700"><span class="font-medium">SQL on FHIR v2 · $sql-run</span><span class="text-indigo-300">›</span><span>Naming the subject</span><span class="text-indigo-300">›</span><span class="font-mono">run-1</span><span class="ml-auto underline">open in spec ↗</span>${note("2")}</div>
    <p class="text-[14px] leading-6 text-gray-800">“<b>subjectReference</b> — A literal location: a relative URL on this server (e.g. <code>ViewDefinition/123</code> or <code>Library/patient-bp-query</code>) or an absolute URL. This is not a canonical URL.”</p></div>`;

  // ③ metadata in one line instead of a 7-row table; the id copies on click
  const meta = `<div class="flex flex-wrap items-center gap-2 text-[12px] text-gray-500" data-widget-id="testRow.meta">
    ${chip("op:sql-run")}<span>fixture</span>${link("data")}<span>helpers</span>${link("get")}${chip("read-only", "bg-green-50 text-green-700")}
    <span class="ml-auto font-mono text-gray-400">sql-on-fhir#run/run-reference ⧉</span>${note("3")}</div>`;

  // ④ code on the left, what the chosen server answered on the right
  const code = `<div class="overflow-hidden rounded-lg border border-gray-200" data-widget-id="testRow.code">
    <div class="flex h-8 items-center border-b border-gray-200 px-3 font-mono text-[12px] text-gray-500">cases/run.ts<span class="text-gray-300">:32</span><span class="ml-auto font-sans text-gray-400">edit ↗</span></div>
    <pre class="px-3 py-2 font-mono text-[12.5px] leading-[1.6] text-gray-800"><span class="text-red-600">const</span> r = <span class="text-red-600">await</span> ctx.fns.<span class="text-indigo-700 underline decoration-dotted">get</span>(<span class="text-blue-800">"$sql-run"</span>, {
  subjectReference: <span class="text-blue-800">"ViewDefinition/ftsof-patients"</span>,
  _format: <span class="text-blue-800">"json"</span>,
});
ctx.<span class="text-purple-700">match</span>(r, {
  status: <span class="text-blue-600">200</span>,
  headers: { <span class="text-blue-800">"content-type"</span>: <span class="text-green-700">/application\\/json/</span> },
  body: ctx.is.<span class="text-purple-700">unordered</span>([
    { id: <span class="text-blue-800">"ftsof-p1"</span>, gender: <span class="text-blue-800">"male"</span>,   birth_date: <span class="text-blue-800">"1980-01-01"</span> },
    { id: <span class="text-blue-800">"ftsof-p2"</span>, gender: <span class="text-blue-800">"female"</span>, birth_date: <span class="text-blue-800">"1990-05-05"</span> },
    { id: <span class="text-blue-800">"ftsof-p3"</span>, gender: <span class="text-blue-800">"female"</span>, birth_date: <span class="text-blue-800">"2001-09-09"</span> },
  ]),
});</pre></div>`;
  // ④ evidence for several requests: one compact row per call (no inner scroll box — the page is the only scroll);
  //   a row opens in place to its headers and body; the failing call is open by default, the others are closed.
  // one HTTP call: a row that opens to headers and body
  const call = (o: { m: string; path: string; st: number; open?: boolean; body?: string; bad?: string }) =>
    `<details class="group/c border-t border-gray-100 first:border-t-0"${o.open ? " open" : ""}>
      <summary class="flex h-7 cursor-pointer list-none items-center gap-2 pl-4"><span class="text-gray-400 transition group-open/c:rotate-90">›</span><span class="w-10 font-semibold">${o.m}</span><span class="min-w-0 flex-1 truncate">${o.path}</span><span class="${o.st >= 400 ? "text-red-600" : "text-green-700"}">${o.st}</span></summary>
      ${o.body ? `<pre class="mb-2 ml-8 whitespace-pre-wrap rounded bg-gray-50 p-2 leading-5">${o.body}</pre>` : ""}${o.bad ? `<div class="mb-2 ml-8 text-[11px] text-red-600">${o.bad}</div>` : ""}
    </details>`;
  // one step — a helper call (ctx.fns.get(…)) or the fixture — as an accordion of its HTTP calls; a failing step is open
  const step = (o: { name: string; calls: string[]; ms: number; bad?: boolean; open?: boolean }) =>
    `<details class="group/st border-t border-gray-200 first:border-t-0"${o.open ? " open" : ""}>
      <summary class="flex h-8 cursor-pointer list-none items-center gap-2"><span class="text-gray-400 transition group-open/st:rotate-90">›</span><span class="font-semibold ${o.bad ? "text-red-600" : "text-gray-800"}">${o.name}</span><span class="ml-auto text-gray-400">${o.calls.length} call${o.calls.length === 1 ? "" : "s"} · ${o.ms} ms</span></summary>
      <div class="pb-2">${o.calls.join("")}</div>
    </details>`;
  // ④ evidence as an accordion: one section per server (its mark, reason, calls and time); a section opens in place to
  //   its calls, which open in turn to headers and body. The failing server is open; no inner scroll box.
  const server = (o: { t: string; s: string; why: string; meta: string; open?: boolean; body?: string }) =>
    `<details class="group/s border-t border-gray-200 first:border-t-0"${o.open ? " open" : ""}>
      <summary class="flex h-10 cursor-pointer list-none items-center gap-2 px-3 text-[13px]"><span class="text-gray-400 transition group-open/s:rotate-90">›</span>${mark(o.s)}<span class="font-medium text-gray-900">${o.t}</span><span class="min-w-0 flex-1 truncate text-gray-500">${o.why}</span><span class="text-[12px] text-gray-400">${o.meta}</span></summary>
      ${o.body ? `<div class="px-3 pb-3 font-mono text-[12px] text-gray-700">${o.body}</div>` : ""}
    </details>`;
  const evidence = `<details open class="group/ev overflow-hidden rounded-lg border border-gray-200" data-widget-id="testRow.evidence">
    <summary class="flex h-9 cursor-pointer list-none items-center gap-2 px-3 text-[12px] text-gray-500 group-open/ev:border-b group-open/ev:border-gray-200"><span class="text-gray-400 transition group-open/ev:rotate-90">›</span><span class="font-medium text-gray-700">Evidence</span><span>1 failed · 1 passed · 1 n/s · 1 not run</span><span class="ml-auto">last run · Dec 3 00:11</span>${note("4")}</summary>
    ${server({ t: "sof-js", s: "fail", why: "match: body — expected 3 items in any order, got 2", meta: "4 calls · 41 ms", open: true, body: `
      ${step({ name: "fixture data", ms: 9, calls: [call({ m: "POST", path: "/ (transaction, 16 entries)", st: 200 })] })}
      ${step({ name: 'ctx.fns.post({ path: "$sql-run", body: {…} })', ms: 14, calls: [call({ m: "POST", path: "/$sql-run", st: 200 })] })}
      ${step({ name: 'ctx.fns.get({ path: "$sql-run", query: {…} })', ms: 18, bad: true, open: true, calls: [
        call({ m: "GET", path: "/$sql-run?subjectReference=ViewDefinition/ftsof-patients&amp;_format=json", st: 200, open: true,
          body: `content-type: application/json\n\n[{"id":"ftsof-p1","gender":"male","birth_date":"1980-01-01"},\n {"id":"ftsof-p2","gender":"female","birth_date":"1990-05-05"}]`,
          bad: "match: body — expected 3 items in any order, got 2 (ftsof-p3 missing)" }),
        call({ m: "GET", path: "/metadata", st: 200 }),
      ] })}` })}
    ${server({ t: "HAPI FHIR JPA", s: "pass", why: "", meta: "3 calls · 28 ms" })}
    ${server({ t: "Aidbox", s: "n/s", why: "no op:sql-run in CapabilityStatement", meta: "1 call" })}
    ${server({ t: "Medplum", s: "—", why: "not run", meta: "" })}
  </details>`;

  // ⑤ every server in one strip, with its reason — not only the failures
  const results = `<div class="flex flex-wrap gap-2" data-widget-id="testRow.results">${servers.map(s =>
    `<span class="inline-flex h-7 items-center gap-2 rounded-md border border-gray-200 px-2 text-[12px]">${mark(s.s)}<span class="text-gray-800">${s.t}</span><span class="text-gray-400">${s.m}</span></span>`).join("")}${note("5")}</div>`;

  const notes = `<ol class="mt-6 list-decimal space-y-1 pl-5 text-[13px] text-gray-600" data-widget-id="testRow.notes">
    <li>Servers that never ran this case fold into one column: the row is not six dots wide.</li>
    <li>The spec comes first: suite › page › section › anchor, the quote, and one link (now the link is shown twice).</li>
    <li>Metadata in one line of chips instead of a seven-row table; the full id is small and copies on click.</li>
    <li>Evidence under the code, the whole block folds to one line with the counts (1 failed · 1 passed · …); inside, an accordion: a section per server with its mark, reason and number of calls; the failing server is open. Inside, a nested accordion: a section per step (the fixture, each ctx.fns call) with its number of calls and time, the failing step open; a row per HTTP call, opening to headers and body. No tabs, no inner scroll.</li>
  </ol>`;

  const body = `<div class="bg-white p-4 text-sm" data-widget-id="testRow.page">${head}${summary}
    <div class="space-y-3 pb-4 pl-10 pr-3">${spec}${meta}<div class="space-y-3">${code}${evidence}</div></div>${notes}</div>`;
  return d.board({ title: "Opened test — proposal", body });
}
