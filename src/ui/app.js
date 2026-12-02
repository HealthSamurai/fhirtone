// fhirtone UI — plain browser JS, no build step. Screens:
//   /results              matrix: chosen servers (and versions) × tests
//   /test?suite&test&pick one test: why it failed, its source, every HTTP call, per column
//   /runs                 list of runs
//   /run/<id>             progress of one run (live)
//   /new                  start a run
const fmtT = s => s ? new Date(s).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "";
const dur = (a, b) => { if (!a) return ""; const ms = (b ? new Date(b) : new Date()) - new Date(a); return ms < 60000 ? (ms / 1000).toFixed(1) + "s" : Math.floor(ms / 60000) + "m " + Math.round(ms % 60000 / 1000) + "s"; };
const bar = (c, total, cls = "bar") => { const t = Math.max(total, 1); return '<div class="' + cls + '">' + ST.map(s => c[s] ? '<b class="' + s + '" style="width:' + (100 * c[s] / t) + '%"></b>' : "").join("") + '</div>'; };
const countsLine = c => ST.filter(s => c[s]).map(s => '<span class="n ' + s + '">' + esc(c[s]) + '</span> ' + WORD[s]).join(" · ") || '<span class="mute">no results</span>';
const api = async p => {const response=await fetch(p);if(!response.ok)throw new Error(response.status===404?'Report not found':'Could not load report ('+response.status+')');return response.json();};
function showError(e){$('main').innerHTML='<div role="alert" class="card"><h1>'+esc(e.message || 'Unable to load report')+'</h1>'+link('/results','Back to coverage')+'</div>';}

const title = t => esc(t).replace(/\[([\w.-]+)\]\s*/g, '<span class="anc">$1</span>');

let S = { es: null, tick: null, filter: "problems", q: "", closed: new Set() };

function go(href) { history.pushState(null, "", href); route(); }
window.onpopstate = route;
document.addEventListener("click", e => {
  const a = e.target.closest("a[data-go]");
  if (a && !e.metaKey && !e.ctrlKey) { e.preventDefault(); go(a.getAttribute("href")); }
});

function route(){loadRoute().catch(showError);}
async function loadRoute() {
  if (S.es) { S.es.close(); S.es = null; }
  clearInterval(S.tick);
  const p = location.pathname;
  for (const a of document.querySelectorAll("header nav a")) a.classList.toggle("on", p === a.getAttribute("href") || (a.getAttribute("href") === "/runs" && p.startsWith("/run/")) || (a.getAttribute("href") === "/results" && p === "/test"));
  liveBadge().catch(()=>{});
  window.scrollTo(0, 0);
  if (p === "/" || p === "/results") return showResults();
  if (p.startsWith("/server/")) return showServer(decodeURIComponent(p.slice(8)));
  if (p === "/test") return showTest();
  if (p === "/runs") return showRuns();
  if (p === "/new") return showNew();
  if (p.startsWith("/run/")) return showRun(decodeURIComponent(p.slice(5)));
  $("main").innerHTML = '<div class="empty">page not found</div>';
}

async function liveBadge() {
  const runs = await api("/api/runs");
  const r = runs.find(r => r.status === "running");
  $("#live").innerHTML = r ? link("/run/" + encodeURIComponent(r.id), "running now · " + esc(r.done) + " / " + esc(r.total), "live") : "";
}
setInterval(()=>liveBadge().catch(()=>{}), 5000);

// ---------------- Results ----------------
const pickOf = () => (new URLSearchParams(location.search).get("pick") || "").split(",").filter(Boolean);
const resHref = pick => "/results" + (pick.length ? "?pick=" + encodeURIComponent(pick.join(",")) : "");
function setPick(p) { go(resHref(p)); }
const vlabel = v => fmtT(v.at) + " — " + v.label;

async function showResults() {
  const pick = pickOf().join(",");
  const d = await api("/api/results?pick=" + encodeURIComponent(pick));
  S.res = d;
  $("main").innerHTML = '<div class="eyebrow">Conformance report</div><h1>Specification coverage</h1><p class="sub">Passes / applicable tests (passed, failed or errored). Multi-anchor tests appear in each cited section. Select a section to inspect its tests.</p><div id="spec"></div><details class="card"><summary>Compare run versions</summary><div class="picker" id="cols"></div></details>';
  drawSpec(d); const comparison=$("#cols").closest("details"); comparison.ontoggle=()=>{if(comparison.open && !$("#cols").children.length)drawCols();};
}

function colCounts(c) { const n = {}; for (const cell of Object.values(c.cells)) for (const [k, v] of Object.entries(cell.counts || {})) n[k] = (n[k] || 0) + v; return n; }

function drawCols() {
  const d = S.res, keys = d.cols.map(c => c.key);
  const card = (c, i) => {
    const any = Object.values(c.cells)[0] || {};
    const sel = '<select aria-label="Compare run version" onchange="setPick(S.res.cols.map((c,j)=>j===' + i + '?this.value:c.key))"><option value="' + esc(c.server) + '"' + (c.runId ? "" : " selected") + '>latest of every suite</option>' +
      (d.versions[c.server] || []).map(v => '<option value="' + esc(c.server + "@" + v.runId) + '"' + (c.runId === v.runId ? " selected" : "") + '>run ' + esc(vlabel(v)) + '</option>').join("") + '</select>';
    return '<div class="colcard"><div class="top"><b>' + link('/server/'+encodeURIComponent(c.server),esc(c.server)) + '</b><span class="mute">' + esc([any.software, any.softwareVersion].filter(Boolean).join(" ") || "") + '</span>' +
      '<button class="x" aria-label="Remove server column" title="remove column" onclick="setPick(S.res.cols.map(c=>c.key).filter((_,j)=>j!==' + i + '))">×</button></div>' + sel +
      '<div class="counts">' + countsLine(colCounts(c)) + '</div></div>';
  };
  const add = '<div class="addcol"><select aria-label="Add a server version" onchange="if(this.value)setPick([...S.res.cols.map(c=>c.key),this.value])"><option value="">+ add a column…</option>' +
    d.servers.map(s => '<optgroup label="' + esc(s) + '"><option value="' + esc(s) + '">' + esc(s) + ' — latest</option>' +
      (d.versions[s] || []).map(v => '<option value="' + esc(s + "@" + v.runId) + '">' + esc(s) + ' — run ' + esc(vlabel(v)) + '</option>').join("") + '</optgroup>').join("") + '</select></div>';
  $("#cols").innerHTML = d.servers.length ? d.cols.map(card).join("") + add : '<div class="empty">No results yet. ' + link("/new", "Start a run →") + '</div>';
}

async function showTest() {
  const q = new URLSearchParams(location.search);
  const suite = q.get("suite"), test = q.get("test"), pick = q.get("pick") || "";
  $("main").innerHTML = '<div class="empty">loading…</div>';
  const d = await api("/api/test?" + new URLSearchParams({ suite, test, pick }));
  S.test = d;
  const t = d.plan || { title: test, path: [], file: "" };
  // neighbours in the same suite, to step through without going back
  const res = S.res && S.res.cols.map(c => c.key).join(",") === pick ? S.res : null;
  const list = d.siblings || [];
  const i = list.indexOf(test);
  const nav = (j, label) => j >= 0 && j < list.length ? link("/test?" + new URLSearchParams({ suite, test: list[j], pick, ...(q.get("col") ? { col: q.get("col") } : {}) }), label, "btn") : '<span class="btn" style="opacity:.4">' + label + '</span>';
  const focus = q.get("col") || (d.cols.find(c => c.result && (c.result.status === "fail" || c.result.status === "error")) || d.cols[0] || {}).key;
  $("main").innerHTML =
    '<div class="crumbs">' + link(resHref(pick.split(",").filter(Boolean)), "Results") + ' › ' + esc(suite) + ' › ' + esc([t.file, ...t.path].join(" › ")) + '</div>' +
    '<div class="row"><h1>' + title(t.title) + '</h1><div class="nav2">' + nav(i - 1, "← previous") + nav(i + 1, "next →") + '</div></div>' +
    '<div class="tabs">' + d.cols.map(c => {
      const r = c.result, ver = c.cell ? [c.cell.software, c.cell.softwareVersion].filter(Boolean).join(" ") : "";
      return '<a class="tab' + (c.key === focus ? " on" : "") + '" href="' + esc("/test?" + new URLSearchParams({ suite, test, pick, col: c.key })) + '" data-go>' + esc(c.server) +
        (r ? '<span class="badge ' + esc(r.status) + '">' + esc(ICON[r.status]) + " " + WORD[r.status] + '</span>' : '<span class="badge skip">not run</span>') +
        '<span class="v">' + esc(c.runId ? fmtT(c.cell?.finishedAt) : "") + (ver ? " · " + esc(ver) : "") + '</span></a>';
    }).join("") + '</div><div class="pane" id="pane"></div>';
  drawPane(d.cols.find(c => c.key === focus), d);
}

function sourceBlock(d, r) {
  const s = d.source, start = d.plan?.line;
  if (!s || !Number.isInteger(start) || start<1 || start>s.lines.length) return "";
  const L = s.lines, from = start - 1;
  const ind = (L[from].match(/^\s*/) || [""])[0].length;
  let to = from + 1;
  while (to < L.length && !(L[to].trim().startsWith("})") && (L[to].match(/^\s*/) || [""])[0].length <= ind)) to++;
  to = Math.min(to, from + 60, L.length - 1);
  const at = r?.message?.match(/at [^\n]*?:(\d+):\d+/);
  const hit = at ? Number(at[1]) : 0;
  let html = "";
  for (let n = from; n <= to; n++) html += '<div class="' + (n + 1 === hit ? "hit" : "") + '"><i>' + (n + 1) + '</i>' + esc(L[n]) + '</div>';
  return '<h3>Test code <span class="src">' + esc(s.file) + ':' + esc(start) + '</span></h3><div class="code">' + html + '</div>';
}

function drawPane(c, d) {
  if (!c) { $("#pane").innerHTML = '<div class="empty">no columns</div>'; return; }
  const r = c.result, calls = r?.exchanges || [];
  const failed = r && (r.status === "fail" || r.status === "error");
  $("#pane").innerHTML = '<h3>Why</h3>' + whyBlock(r) + sourceBlock(d, r) +
    (r && r.status !== "unsupported" ? '<h3>HTTP calls (' + calls.length + ')</h3>' + (calls.length ? '<div class="calls">' + calls.map((x, i) => callBlock(x, i, calls.length, failed)).join("") + '</div>' : '<div class="mute">No calls recorded' + (c.runId || c.cell ? " (runs before calls were recorded do not have them)" : "") + '.</div>') : "");
}

// ---------------- Runs ----------------
async function showRuns() {
  const runs = await api("/api/runs");
  $("main").innerHTML = '<div class="row"><div><h1>Runs</h1><div class="sub">Every time suites were run against servers.</div></div></div>' +
    '<div class="card">' + (runs.length ? '<table class="runs"><thead><tr><th>started</th><th>status</th><th>suites</th><th>servers</th><th>results</th><th></th></tr></thead><tbody>' +
      runs.map(r => '<tr class="r"><td><b>' + link('/run/'+encodeURIComponent(r.id),esc(fmtT(r.startedAt))) + '</b><div class="mute mono">' + esc(dur(r.startedAt, r.finishedAt)) + '</div></td>' +
        '<td><span class="badge ' + esc(r.status) + '">' + esc(r.status) + '</span></td><td>' + esc(r.suites.join(", ")) + '</td><td>' + esc(r.servers.join(", ")) + '</td>' +
        '<td>' + countsLine(r.counts) + '</td><td>' + bar(r.counts, r.total) + '</td></tr>').join("") + '</tbody></table>' : '<div class="empty">No runs yet.</div>') + '</div>';
}

// ---------------- One run (progress) ----------------
async function fetchRun(id) {
  const r=await fetch("/api/runs/"+encodeURIComponent(id));
  if(r.ok)return r.json();
  return null;
}
async function showRun(id) {
  const d = await fetchRun(id);
  if (!d) { $("main").innerHTML = '<div class="empty">run not found</div>'; return; }
  S.view = { id, ...d, liveTests: {}, cellState: {}, log: [] };
  drawRun();
  if (d.info.status === "running") follow(id);
}
function follow(id) {
  const es = new EventSource("/api/runs/" + encodeURIComponent(id) + "/events");
  S.es = es;
  let pending = false;
  const refresh = () => { if (pending) return; pending = true; setTimeout(() => (async () => { pending = false; const d = await fetchRun(id); if (d && S.view?.id === id) { Object.assign(S.view, d); drawRun(); liveBadge().catch(()=>{}); } })().catch(showError), 150); };
  es.onmessage = ev => {
    let e; try { e=JSON.parse(ev.data); } catch { return; } const v = S.view;
    if (!v || v.id !== id) return;
    if (e.type === "log") v.log.push({ cls: "m", text: e.msg });
    if (e.type === "test") { (v.liveTests[e.server + "|" + e.suite] ??= []).push(e); v.log.push({ cls: e.status, text: "[" + e.server + "] " + e.suite + " · " + e.name }); }
    if (e.type === "cell") { v.cellState[e.server + "|" + e.suite] = e.state; if (e.state === "done") refresh(); }
    if (e.type === "done") refresh();
    drawLive();
  };
  es.addEventListener("end", () => { es.close(); refresh(); });
  S.tick = setInterval(() => { const el = $("#elapsed"); if (el && S.view) el.textContent = dur(S.view.info.startedAt, S.view.info.finishedAt); }, 1000);
}
function drawRun() {
  const v = S.view, info = v.info;
  const total = Object.values(v.plan).reduce((a, t) => a + t.length, 0) * (info.servers || []).length;
  const c = {}; for (const r of v.results) c[r.status] = (c[r.status] || 0) + 1;
  const running = info.status === "running";
  const resPick = (info.servers || []).map(sv => sv.id + "@" + v.id);
  $("main").innerHTML =
    '<div class="crumbs">' + link("/runs", "Runs") + '</div>' +
    '<div class="row"><h1>Run ' + esc(fmtT(info.startedAt)) + '</h1><span class="badge ' + esc(info.status || "done") + '">' + esc(info.status || "done") + '</span>' +
    '<div class="nav2">' + (v.running ? '<button class="btn" id="stop">Stop</button>' : "") +
    (running ? "" : link(resHref(resPick), "See results →", "btn dark")) + '</div></div>' +
    '<div class="sub">took <span id="elapsed">' + dur(info.startedAt, info.finishedAt) + '</span>' + (info.current ? ' · now: <b>' + esc(info.current) + '</b>' : "") + '</div>' +
    (info.error ? '<div class="why" style="margin-top:12px"><div class="head">Run failed</div><pre>' + esc(info.error) + '</pre></div>' : "") +
    '<div class="card"><div class="big"><div class="num">' + v.results.length + '<small>of ' + total + ' tests</small></div>' +
    ST.filter(s => s !== "skip" || c.skip).map(s => '<div class="num ' + s + '">' + (c[s] || 0) + '<small>' + WORD[s] + '</small></div>').join("") + '</div>' +
    bar(c, total, "bar pbar") + '</div>' +
    '<div class="card"><h2>Servers × suites</h2><div class="cells" id="cells"></div></div>' +
    (running || v.log.length ? '<div class="card"><h2>Live log</h2><div class="log" id="log"></div></div>' : "");
  if($('#stop')) $('#stop').onclick=()=>fetch('/api/runs/'+encodeURIComponent(v.id)+'/stop',{method:'POST',headers:{'content-type':'application/json'}}).catch(showError);
  drawLive();
}
function drawLive() {
  const v = S.view; if (!v) return;
  const info = v.info, cells = [];
  for (const sv of info.servers || []) for (const su of info.suites || []) {
    const k = sv.id + "|" + su.id;
    const rs = v.results.filter(r => r.server === sv.id && r.suite === su.id);
    const live = v.liveTests[k] || [];
    const st = v.cellState[k] || (rs.length ? "done" : (info.current === sv.id + ": " + su.id ? "running" : "pending"));
    const items = rs.length ? rs.map(r => r.status) : live.map(t => t.status);
    const c = {}; for (const s of items) c[s] = (c[s] || 0) + 1;
    const body = '<div class="k">' + esc(sv.id) + ' · ' + esc(su.id) + '</div><div class="v">' +
      (st === "pending" ? "waiting" : st === "running" ? "running · " + items.length + " / " + esc(su.tests) : countsLine(c)) +
      (sv.error ? ' <span style="color:var(--fail)">' + esc(sv.error) + '</span>' : "") + '</div>' +
      '<div class="dots">' + Array.from({ length: su.tests }, (_, i) => '<i class="' + esc(items[i]) + '"></i>').join("") + '</div>';
    cells.push(st === "done" ? link(resHref([sv.id + "@" + v.id]), body, "cell") : '<div class="cell ' + (st === "running" ? "running" : "") + '">' + body + '</div>');
  }
  const el = $("#cells"); if (el) el.innerHTML = cells.join("") || '<div class="empty">planning…</div>';
  const lg = $("#log");
  if (lg) { lg.innerHTML = v.log.slice(-300).map(l => '<div class="' + esc(l.cls) + '">' + (l.cls === "m" ? "" : (ICON[l.cls] || "") + " ") + esc(l.text) + '</div>').join(""); lg.scrollTop = lg.scrollHeight; }
}

// ---------------- New run ----------------
async function showNew() {
  $("main").innerHTML = '<h1>New run</h1><div class="sub">loading the registry…</div>';
  const cat = await api("/api/catalog");
  const opt = (kind, e) => '<label class="opt"><input type="checkbox" name="' + kind + '" value="' + esc(e.id) + '" checked><div><div class="t">' + esc(e.id) + '</div><div class="d">' + esc(e.title || "") + '</div>' +
    '<div class="src">' + esc(e.repo.replace(/^git\+/, "")) + '#' + esc(e.ref || "main") + '</div>' +
    (kind === "server" ? '<div class="d">' + (e.url ? 'uses the running instance at ' + esc(e.url) : 'fhirtone will start it (docker)') + '</div>' : "") + '</div></label>';
  $("main").innerHTML = '<div class="crumbs">' + link("/runs", "Runs") + '</div><h1>New run</h1><div class="sub">Choose what to test and against which servers. Registry: <span class="src">' + esc(cat.registry || "none") + '</span>' +
    (cat.error ? ' — <b style="color:var(--fail)">' + esc(cat.error) + '</b>' : "") + '</div>' +
    '<div class="card"><div class="pick"><div><h2>Suites</h2>' + cat.suites.map(e => opt("suite", e)).join("") + '</div>' +
    '<div><h2>Servers</h2>' + cat.servers.map(e => opt("server", e)).join("") + '</div></div>' +
    '<div style="margin-top:16px"><button class="btn green" id="start">Start run</button></div></div>';
  if (!cat.suites.length || !cat.servers.length) {$('#start').disabled=true;$('#start').insertAdjacentHTML('beforebegin','<p>No selectable registry entries. Run local suites with <code>fhirtone run</code>.</p>');return;}
  $("#start").onclick = () => (async () => {
    const pick = n => [...document.querySelectorAll('input[name=' + n + ']:checked')].map(i => i.value);
    $("#start").disabled = true;
    const { id } = await (await fetch("/api/runs", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ suites: pick("suite"), servers: pick("server") }) })).json();
    await new Promise(r => setTimeout(r, 400));
    if (!id) throw new Error("Could not start run. Select at least one suite and server.");
    go("/run/" + encodeURIComponent(id));
  })().catch(showError);
}

route();

async function showServer(id) {
  const d = await api('/api/server/'+encodeURIComponent(id));
  if (d.error) { $('main').innerHTML='<h1>Server not found</h1>'+link('/results','View recorded servers'); return; }
  const groups=Map.groupBy(d.failures,r=>r.suite);
  const total = c => Object.values(c).reduce((a,b)=>a+b,0);
  $('main').innerHTML=`<div class="eyebrow">Server report</div><h1>${esc(id)}</h1><p>${link('/results?'+new URLSearchParams({server:id}),'Explore specification coverage →')}</p>
  <section class="card"><h2>Latest results</h2><strong class="big-rate rate ${parseInt(applicableRate(d.totals))>=90?'good':parseInt(applicableRate(d.totals))>=50?'mixed':'poor'}">${applicableRate(d.totals)}</strong> of applicable tests passed<p>${total(d.totals)} outcomes · latest run of each of ${d.suites.length} suites</p>${countsLine(d.totals)}${bar(d.totals,total(d.totals))}</section>
  <section class="card"><h2>Not supported</h2>${d.reasons.length?'<ul>'+d.reasons.map(([why,n])=>`<li><strong>${n}</strong> · ${esc(why)}</li>`).join('')+'</ul>':'No unsupported tests.'}</section>
  <section class="card"><h2>Failures and errors</h2>${d.failures.length?[...groups].map(([suite,rows])=>`<h3>${esc(suite)}</h3><ul>${rows.map(r=>`<li>${esc(r.status)} · ${link('/test?'+new URLSearchParams({suite:r.suite,test:r.test,pick:id+'@'+r.runId}),esc(r.test))}<small class="reason">${esc(r.message)}</small></li>`).join('')}</ul>`).join(''):'No failures or errors.'}</section>
  <section class="card"><h2>Run history</h2><p>Newest first. Each rate covers only the suites in that run.</p><div class="scroll-x"><table class="spec-table"><thead><tr><th>Run</th><th>Version</th><th>Suites</th><th>Pass rate</th><th>Outcomes</th></tr></thead><tbody>${d.history.map(r=>`<tr><th>${link('/run/'+encodeURIComponent(r.runId),esc(fmtT(r.at)))}</th><td>${esc(r.version)}</td><td>${esc(r.suites.join(', '))}</td><td>${applicableRate(r.counts)}${bar(r.counts,total(r.counts))}</td><td>${countsLine(r.counts)}</td></tr>`).join('')}</tbody></table></div></section>`;
}

function applicableRate(c){const n=(c.pass||0)+(c.fail||0)+(c.error||0);return n?Math.round(100*(c.pass||0)/n)+'%':'—';}
