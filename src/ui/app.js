// fhirtone UI — plain browser JS, no build step. Screens:
//   /results              matrix: chosen servers (and versions) × tests
//   /test?suite&test&pick one test: why it failed, its source, every HTTP call, per column
//   /runs                 list of runs
//   /run/<id>             progress of one run (live)
//   /new                  start a run
const $ = s => document.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const ST = ["pass", "fail", "unsupported", "skip", "error"];
const ICON = { pass: "✔", fail: "✘", unsupported: "–", skip: "○", error: "!" };
const WORD = { pass: "passed", fail: "failed", unsupported: "not supported", skip: "skipped", error: "error" };
const fmtT = s => s ? new Date(s).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "";
const dur = (a, b) => { if (!a) return ""; const ms = (b ? new Date(b) : new Date()) - new Date(a); return ms < 60000 ? (ms / 1000).toFixed(1) + "s" : Math.floor(ms / 60000) + "m " + Math.round(ms % 60000 / 1000) + "s"; };
const bar = (c, total, cls = "bar") => { const t = Math.max(total, 1); return '<div class="' + cls + '">' + ST.map(s => c[s] ? '<b class="' + s + '" style="width:' + (100 * c[s] / t) + '%"></b>' : "").join("") + '</div>'; };
const countsLine = c => ST.filter(s => c[s]).map(s => '<span class="n ' + s + '">' + c[s] + '</span> ' + WORD[s]).join(" · ") || '<span class="mute">no results</span>';
const api = async p => (await fetch(p)).json();
const link = (href, html, cls = "") => '<a class="' + cls + '" href="' + esc(href) + '" data-go>' + html + '</a>';
const title = t => esc(t).replace(/\[([\w.-]+)\]\s*/g, '<span class="anc">$1</span>');

let S = { es: null, tick: null, filter: "problems", q: "", closed: new Set() };

function go(href) { history.pushState(null, "", href); route(); }
window.onpopstate = route;
document.addEventListener("click", e => {
  const a = e.target.closest("a[data-go]");
  if (a && !e.metaKey && !e.ctrlKey) { e.preventDefault(); go(a.getAttribute("href")); }
});

async function route() {
  if (S.es) { S.es.close(); S.es = null; }
  clearInterval(S.tick);
  const p = location.pathname;
  for (const a of document.querySelectorAll("header nav a")) a.classList.toggle("on", p === a.getAttribute("href") || (a.getAttribute("href") === "/runs" && p.startsWith("/run/")) || (a.getAttribute("href") === "/results" && p === "/test"));
  liveBadge();
  window.scrollTo(0, 0);
  if (p === "/" || p === "/results") return showResults();
  if (p === "/test") return showTest();
  if (p === "/runs") return showRuns();
  if (p === "/new") return showNew();
  if (p.startsWith("/run/")) return showRun(decodeURIComponent(p.slice(5)));
  $("main").innerHTML = '<div class="empty">page not found</div>';
}

async function liveBadge() {
  const runs = await api("/api/runs");
  const r = runs.find(r => r.status === "running");
  $("#live").innerHTML = r ? link("/run/" + encodeURIComponent(r.id), "running now · " + r.done + " / " + r.total, "live") : "";
}
setInterval(liveBadge, 5000);

// ---------------- Results ----------------
const pickOf = () => (new URLSearchParams(location.search).get("pick") || "").split(",").filter(Boolean);
const resHref = pick => "/results" + (pick.length ? "?pick=" + encodeURIComponent(pick.join(",")) : "");
function setPick(p) { history.replaceState(null, "", resHref(p)); loadResults(); }
const vlabel = v => fmtT(v.at) + " — " + v.label;

async function showResults() {
  $("main").innerHTML = '<div class="row"><div><h1>Results</h1><div class="sub">Each column is a server. By default it shows the latest result of every suite; pick a run to see an older version, or add the same server twice to compare.</div></div></div>' +
    '<div class="card"><h2>Columns</h2><div class="picker" id="cols"></div></div>' +
    '<div class="card"><div class="tools" id="tools"></div><div id="mx"><div class="empty">loading…</div></div></div>';
  await loadResults();
}

async function loadResults() {
  const d = await api("/api/results?pick=" + encodeURIComponent(pickOf().join(",")));
  S.res = d;
  S.by = new Map(d.results.map(r => [r.suite + "|" + r.test + "|" + r.col, r]));
  drawCols(); drawTools(); drawMatrix();
}

function colCounts(c) { const n = {}; for (const cell of Object.values(c.cells)) for (const [k, v] of Object.entries(cell.counts || {})) n[k] = (n[k] || 0) + v; return n; }

function drawCols() {
  const d = S.res, keys = d.cols.map(c => c.key);
  const card = (c, i) => {
    const any = Object.values(c.cells)[0] || {};
    const sel = '<select onchange="setPick(S.res.cols.map((c,j)=>j===' + i + '?this.value:c.key))"><option value="' + esc(c.server) + '"' + (c.runId ? "" : " selected") + '>latest of every suite</option>' +
      (d.versions[c.server] || []).map(v => '<option value="' + esc(c.server + "@" + v.runId) + '"' + (c.runId === v.runId ? " selected" : "") + '>run ' + esc(vlabel(v)) + '</option>').join("") + '</select>';
    return '<div class="colcard"><div class="top"><b>' + esc(c.server) + '</b><span class="mute">' + esc([any.software, any.softwareVersion].filter(Boolean).join(" ") || "") + '</span>' +
      '<button class="x" title="remove column" onclick="setPick(S.res.cols.map(c=>c.key).filter((_,j)=>j!==' + i + '))">×</button></div>' + sel +
      '<div class="counts">' + countsLine(colCounts(c)) + '</div></div>';
  };
  const add = '<div class="addcol"><select onchange="if(this.value)setPick([...S.res.cols.map(c=>c.key),this.value])"><option value="">+ add a column…</option>' +
    d.servers.map(s => '<optgroup label="' + esc(s) + '"><option value="' + esc(s) + '">' + esc(s) + ' — latest</option>' +
      (d.versions[s] || []).map(v => '<option value="' + esc(s + "@" + v.runId) + '">' + esc(s) + ' — run ' + esc(vlabel(v)) + '</option>').join("") + '</optgroup>').join("") + '</select></div>';
  $("#cols").innerHTML = d.servers.length ? d.cols.map(card).join("") + add : '<div class="empty">No results yet. ' + link("/new", "Start a run →") + '</div>';
}

// rows the current filter keeps
function rowsOf(filter, q) {
  const d = S.res, out = [];
  for (const [sid, su] of Object.entries(d.suites).sort()) for (const t of su.plan) {
    if (q && !(t.id.toLowerCase().includes(q))) continue;
    const st = d.cols.map(c => S.by.get(sid + "|" + t.id + "|" + c.key)?.status);
    const keep = filter === "all" ? true
      : filter === "problems" ? st.some(x => x === "fail" || x === "error")
      : filter === "differs" ? new Set(st).size > 1
      : filter === "unsupported" ? st.some(x => x === "unsupported" || x === "skip") : true;
    if (keep) out.push([sid, t]);
  }
  return out;
}

function drawTools() {
  const q = S.q.toLowerCase();
  const chips = [["problems", "failing"], ["differs", "different between columns"], ["unsupported", "not supported"], ["all", "all tests"]];
  $("#tools").innerHTML = chips.map(([k, l]) => '<button class="chip' + (S.filter === k ? " on" : "") + '" onclick="S.filter=\'' + k + '\';drawTools();drawMatrix()">' + l + '<small>' + rowsOf(k, q).length + '</small></button>').join("") +
    '<input id="q" placeholder="search tests or anchors…" value="' + esc(S.q) + '">';
  $("#q").oninput = e => { S.q = e.target.value; drawMatrix(); const p = $("#q").selectionStart; drawTools(); $("#q").focus(); $("#q").setSelectionRange(p, p); };
}

// short "why" under a failed cell: Expected/Received or the first line of the message
function hintOf(r) {
  if (r.status === "unsupported") return r.reason || "";
  const m = r.message || "";
  const e = m.match(/Expected:\s*(.+)/), g = m.match(/Received:\s*(.+)/);
  if (e && g) return "expected " + e[1].trim() + ", got " + g[1].trim();
  return m.split("\n").find(l => l.trim() && !/^\s*at /.test(l)) || "";
}

function testHref(sid, t, focus) {
  const p = new URLSearchParams({ suite: sid, test: t.id });
  const pick = S.res.cols.map(c => c.key);
  if (pick.length) p.set("pick", pick.join(","));
  if (focus) p.set("col", focus);
  return "/test?" + p;
}

function drawMatrix() {
  const d = S.res; if (!d) return;
  const cols = d.cols;
  if (!cols.length) { $("#mx").innerHTML = '<div class="empty">Add a column above.</div>'; return; }
  const rows = rowsOf(S.filter, S.q.toLowerCase());
  const head = c => { const any = Object.values(c.cells)[0] || {};
    return '<th>' + esc(c.server) + '<div class="sw">' + esc([any.software, any.softwareVersion].filter(Boolean).join(" ") || "version unknown") + '</div>' +
      '<div class="sw">' + (c.runId ? "run " + esc(fmtT(any.finishedAt || any.startedAt)) : "latest") + '</div></th>'; };
  let html = '<table class="mx"><thead><tr><th class="tt">test</th>' + cols.map(head).join("") + '</tr></thead><tbody>';
  let lastSuite = "", grp = "";
  for (const [sid, t] of rows) {
    if (sid !== lastSuite) {
      lastSuite = sid; grp = "";
      const su = d.suites[sid], closed = S.closed.has(sid);
      html += '<tr class="suite" onclick="S.closed.has(\'' + esc(sid) + '\')?S.closed.delete(\'' + esc(sid) + '\'):S.closed.add(\'' + esc(sid) + '\');drawMatrix()"><td><span class="tw">' + (closed ? "▸" : "▾") + '</span>' + esc(sid) +
        '<span class="src">' + esc((su.source?.sha || "").slice(0, 7)) + '</span></td>' +
        cols.map(c => { const cell = c.cells[sid]; if (!cell) return '<td class="sum mute">not run</td>';
          const n = cell.counts || {};
          const other = cell.suiteSha && su.source?.sha && cell.suiteSha !== su.source.sha;
          return '<td class="sum">' + ST.filter(s => n[s]).map(s => '<span class="n ' + s + '">' + n[s] + ICON[s] + '</span>').join(" ") +
            (other ? '<div class="sw mute" title="this column ran another version of the suite">suite @ ' + esc(cell.suiteSha.slice(0, 7)) + '</div>' : "") + '</td>'; }).join("") + '</tr>';
    }
    if (S.closed.has(sid)) continue;
    const g = [t.file, ...t.path].join(" › ");
    if (g !== grp) { html += '<tr class="grp"><td colspan="' + (cols.length + 1) + '">' + esc(g) + '</td></tr>'; grp = g; }
    html += '<tr class="t"><td class="tt">' + link(testHref(sid, t), title(t.title)) + '</td>' + cols.map(c => {
      const r = S.by.get(sid + "|" + t.id + "|" + c.key);
      if (!r) return '<td class="c none">' + (c.cells[sid] ? "?" : "") + '</td>';
      const h = r.status === "pass" ? "" : hintOf(r);
      return '<td class="c ' + r.status + '" title="' + esc(h) + '" onclick="go(\'' + esc(testHref(sid, t, c.key)).replace(/'/g, "\\'") + '\')">' + ICON[r.status] +
        (r.ms ? '<span class="ms">' + r.ms + 'ms</span>' : "") + (h ? '<span class="hint">' + esc(h) + '</span>' : "") + '</td>';
    }).join("") + '</tr>';
  }
  html += '</tbody></table>';
  $("#mx").innerHTML = rows.length ? html : '<div class="empty">' + (S.filter === "problems" && !S.q ? "Nothing fails here. 🎉" : "No tests match.") + '</div>';
}

// ---------------- One test ----------------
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
        (r ? '<span class="badge ' + r.status + '">' + ICON[r.status] + " " + WORD[r.status] + '</span>' : '<span class="badge skip">not run</span>') +
        '<span class="v">' + esc(c.runId ? fmtT(c.cell?.finishedAt) : "") + (ver ? " · " + esc(ver) : "") + '</span></a>';
    }).join("") + '</div><div class="pane" id="pane"></div>';
  drawPane(d.cols.find(c => c.key === focus), d);
}

function whyBlock(r) {
  if (!r) return '<div class="why skip"><div class="head">Not run</div>This server has no result for this suite in the chosen run.</div>';
  if (r.status === "pass") return '<div class="why pass"><div class="head">✔ Passed in ' + r.ms + ' ms</div></div>';
  if (r.status === "unsupported") return '<div class="why unsupported"><div class="head">Not supported by this server</div>' + esc(r.reason || "") + '<div class="mute" style="margin-top:6px">The test was not run: it asks for a capability the server does not declare in its CapabilityStatement.</div></div>';
  const m = (r.message || "(no message)").replace(/\n\s+at .*$/gm, "").trim();
  const html = esc(m).replace(/^(Expected:.*)$/m, '<span class="exp">$1</span>').replace(/^(Received:.*)$/m, '<span class="rec">$1</span>');
  return '<div class="why ' + r.status + '"><div class="head">✘ ' + (r.status === "error" ? "Error" : "Failed") + (r.ms ? ' after ' + r.ms + ' ms' : "") + '</div><pre>' + html + '</pre></div>';
}

function sourceBlock(d, r) {
  const s = d.source, start = d.plan?.line;
  if (!s || !start) return "";
  const L = s.lines, from = start - 1;
  const ind = (L[from].match(/^\s*/) || [""])[0].length;
  let to = from + 1;
  while (to < L.length && !(L[to].trim().startsWith("})") && (L[to].match(/^\s*/) || [""])[0].length <= ind)) to++;
  to = Math.min(to, from + 60, L.length - 1);
  const at = r?.message?.match(/at [^\n]*?:(\d+):\d+/);
  const hit = at ? Number(at[1]) : 0;
  let html = "";
  for (let n = from; n <= to; n++) html += '<div class="' + (n + 1 === hit ? "hit" : "") + '"><i>' + (n + 1) + '</i>' + esc(L[n]) + '</div>';
  return '<h3>Test code <span class="src">' + esc(s.file) + ':' + start + '</span></h3><div class="code">' + html + '</div>';
}

const pretty = (body, headers) => {
  if (!body) return '<span class="mute">(empty)</span>';
  try { return esc(JSON.stringify(JSON.parse(body), null, 2)); } catch { return esc(body); }
};
const hdrs = h => { const e = Object.entries(h || {}); return e.length ? '<details class="hd"><summary>headers (' + e.length + ')' + (h["content-type"] ? " · " + esc(h["content-type"]) : "") + (h.etag ? " · etag " + esc(h.etag) : "") + (h.location ? " · location " + esc(h.location) : "") + '</summary><pre>' + e.map(([k, v]) => esc(k) + ": " + esc(v)).join("\n") + '</pre></details>' : ""; };

function callBlock(x, i, n, failed) {
  const cls = !x.status ? "bad" : x.status < 300 ? "ok" : x.status < 400 ? "redir" : "bad";
  const u = x.url.replace(/^https?:\/\/[^/]+/, "");
  const open = failed && i === n - 1;
  return '<details class="call"' + (open ? " open" : "") + '><summary>' + (x.note ? '<span class="note">' + esc(x.note) + '</span>' : '') + '<span class="m">' + esc(x.method) + '</span><span class="u" title="' + esc(x.url) + '">' + esc(u) + '</span>' +
    '<span class="s ' + cls + '">' + esc(x.status ?? "no response") + '</span><span class="mute mono">' + x.ms + ' ms</span></summary>' +
    '<div class="io"><div><h4>Request</h4><pre class="hd">' + hdrs(x.reqHeaders) + '</pre><pre>' + (x.reqBody ? pretty(x.reqBody) : '<span class="mute">(no body)</span>') + '</pre></div>' +
    '<div><h4>Response</h4>' + (x.error ? '<pre style="color:var(--fail)">' + esc(x.error) + '</pre>' : '<pre class="hd">' + hdrs(x.resHeaders) + '</pre><pre>' + pretty(x.resBody) + '</pre>') + '</div></div></details>';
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
      runs.map(r => '<tr class="r" onclick="go(\'/run/' + encodeURIComponent(r.id) + '\')"><td><b>' + esc(fmtT(r.startedAt)) + '</b><div class="mute mono">' + esc(dur(r.startedAt, r.finishedAt)) + '</div></td>' +
        '<td><span class="badge ' + esc(r.status) + '">' + esc(r.status) + '</span></td><td>' + esc(r.suites.join(", ")) + '</td><td>' + esc(r.servers.join(", ")) + '</td>' +
        '<td>' + countsLine(r.counts) + '</td><td>' + bar(r.counts, r.total) + '</td></tr>').join("") + '</tbody></table>' : '<div class="empty">No runs yet.</div>') + '</div>';
}

// ---------------- One run (progress) ----------------
async function fetchRun(id) {
  for (let i = 0; i < 20; i++) { const r = await fetch("/api/runs/" + encodeURIComponent(id)); if (r.ok) return r.json(); await new Promise(r => setTimeout(r, 300)); }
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
  const refresh = () => { if (pending) return; pending = true; setTimeout(async () => { pending = false; const d = await fetchRun(id); if (d && S.view?.id === id) { Object.assign(S.view, d); drawRun(); liveBadge(); } }, 150); };
  es.onmessage = ev => {
    const e = JSON.parse(ev.data), v = S.view;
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
    '<div class="nav2">' + (v.running ? '<button class="btn" onclick="fetch(\'/api/runs/' + encodeURIComponent(v.id) + '/stop\',{method:\'POST\'})">Stop</button>' : "") +
    (running ? "" : link(resHref(resPick), "See results →", "btn dark")) + '</div></div>' +
    '<div class="sub">took <span id="elapsed">' + dur(info.startedAt, info.finishedAt) + '</span>' + (info.current ? ' · now: <b>' + esc(info.current) + '</b>' : "") + '</div>' +
    (info.error ? '<div class="why" style="margin-top:12px"><div class="head">Run failed</div><pre>' + esc(info.error) + '</pre></div>' : "") +
    '<div class="card"><div class="big"><div class="num">' + v.results.length + '<small>of ' + total + ' tests</small></div>' +
    ST.filter(s => s !== "skip" || c.skip).map(s => '<div class="num ' + s + '">' + (c[s] || 0) + '<small>' + WORD[s] + '</small></div>').join("") + '</div>' +
    bar(c, total, "bar pbar") + '</div>' +
    '<div class="card"><h2>Servers × suites</h2><div class="cells" id="cells"></div></div>' +
    (running || v.log.length ? '<div class="card"><h2>Live log</h2><div class="log" id="log"></div></div>' : "");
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
      (st === "pending" ? "waiting" : st === "running" ? "running · " + items.length + " / " + su.tests : countsLine(c)) +
      (sv.error ? ' <span style="color:var(--fail)">' + esc(sv.error) + '</span>' : "") + '</div>' +
      '<div class="dots">' + Array.from({ length: su.tests }, (_, i) => '<i class="' + (items[i] || "") + '"></i>').join("") + '</div>';
    cells.push(st === "done" ? link(resHref([sv.id + "@" + v.id]), body, "cell") : '<div class="cell ' + (st === "running" ? "running" : "") + '">' + body + '</div>');
  }
  const el = $("#cells"); if (el) el.innerHTML = cells.join("") || '<div class="empty">planning…</div>';
  const lg = $("#log");
  if (lg) { lg.innerHTML = v.log.slice(-300).map(l => '<div class="' + l.cls + '">' + (l.cls === "m" ? "" : (ICON[l.cls] || "") + " ") + esc(l.text) + '</div>').join(""); lg.scrollTop = lg.scrollHeight; }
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
  $("#start").onclick = async () => {
    const pick = n => [...document.querySelectorAll('input[name=' + n + ']:checked')].map(i => i.value);
    $("#start").disabled = true;
    const { id } = await (await fetch("/api/runs", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ suites: pick("suite"), servers: pick("server") }) })).json();
    await new Promise(r => setTimeout(r, 400));
    go("/run/" + encodeURIComponent(id));
  };
}

route();
