// Single-page UI (no build step, no dependencies).
export const PAGE = /* html */ `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>fhirtone</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>
:root{--bg:#f6f7f9;--card:#fff;--line:#e4e7ec;--text:#1d2433;--mute:#6b7385;--pass:#16a34a;--passbg:#e8f7ee;--fail:#dc2626;--failbg:#fdecec;
--uns:#8a93a6;--unsbg:#f1f2f5;--err:#b45309;--errbg:#fff4dc;--run:#2563eb;--runbg:#e8f0ff}
*{box-sizing:border-box}body{margin:0;font:13px/1.45 -apple-system,BlinkMacSystemFont,"Inter",system-ui,sans-serif;background:var(--bg);color:var(--text)}
a{color:inherit;text-decoration:none}button{font:inherit;cursor:pointer}
.app{display:grid;grid-template-columns:270px 1fr;height:100vh}
aside{border-right:1px solid var(--line);background:var(--card);display:flex;flex-direction:column;min-height:0}
.brand{padding:14px 16px;font-weight:700;font-size:16px;display:flex;align-items:center;gap:8px;border-bottom:1px solid var(--line)}
.brand i{width:10px;height:10px;border-radius:50%;background:linear-gradient(135deg,#16a34a,#2563eb);display:inline-block}
.newbtn{margin:12px 16px;padding:8px 10px;border-radius:8px;border:0;background:var(--text);color:#fff;font-weight:600}
.runs{overflow:auto;flex:1;padding:0 8px 12px}
.run{display:block;padding:8px 10px;border-radius:8px;margin:2px 0;border:1px solid transparent}
.run:hover{background:var(--bg)}.run.on{background:var(--runbg);border-color:#c9d8ff}
.run .t{font-weight:600;font-size:12px;display:flex;justify-content:space-between;gap:6px}.run .s{color:var(--mute);font-size:11px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.bar{height:4px;border-radius:2px;background:var(--line);overflow:hidden;display:flex;margin-top:5px}
.bar b{display:block;height:100%}.bar .pass{background:var(--pass)}.bar .fail{background:var(--fail)}.bar .unsupported,.bar .skip{background:#c4c9d4}.bar .error{background:#f59e0b}
.badge{font-size:10px;font-weight:600;padding:1px 6px;border-radius:9px;text-transform:uppercase;letter-spacing:.03em}
.badge.running{background:var(--runbg);color:var(--run)}.badge.done{background:var(--passbg);color:var(--pass)}.badge.failed,.badge.aborted{background:var(--failbg);color:var(--fail)}
main{overflow:auto;min-width:0}
.wrap{padding:18px 22px;max-width:1500px}
h1{font-size:18px;margin:0 0 2px}.sub{color:var(--mute);font-size:12px}
.card{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:14px 16px;margin:14px 0}
.card h2{font-size:13px;margin:0 0 10px;text-transform:uppercase;letter-spacing:.05em;color:var(--mute)}
.pick{display:grid;grid-template-columns:1fr 1fr;gap:18px}
.opt{display:flex;gap:8px;align-items:flex-start;padding:8px;border:1px solid var(--line);border-radius:8px;margin:6px 0;cursor:pointer}
.opt:hover{border-color:#b9c2d3}.opt input{margin-top:3px}.opt .n{font-weight:600}.opt .d{color:var(--mute);font-size:12px}
.go{padding:9px 18px;border:0;border-radius:8px;background:var(--pass);color:#fff;font-weight:600;font-size:14px}
.go:disabled{opacity:.5}
.head{display:flex;justify-content:space-between;align-items:flex-start;gap:16px}
.big{display:flex;gap:18px;margin-top:10px;flex-wrap:wrap}
.num{font-size:22px;font-weight:700}.num small{display:block;font-size:11px;font-weight:500;color:var(--mute);text-transform:uppercase;letter-spacing:.04em}
.num.pass{color:var(--pass)}.num.fail{color:var(--fail)}.num.unsupported{color:var(--uns)}.num.error{color:var(--err)}
.pbar{height:8px;border-radius:4px;background:var(--line);overflow:hidden;display:flex;margin-top:12px}
.pbar b{display:block;height:100%;transition:width .3s}.pbar .pass{background:var(--pass)}.pbar .fail{background:var(--fail)}.pbar .unsupported,.pbar .skip{background:#c4c9d4}.pbar .error{background:#f59e0b}
.cells{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:10px}
.cell{border:1px solid var(--line);border-radius:8px;padding:10px 12px;position:relative;overflow:hidden}
.cell .k{font-weight:600}.cell .v{color:var(--mute);font-size:12px;margin-top:2px}
.cell.running{border-color:#9db8ff;background:var(--runbg)}.cell.running::after{content:"";position:absolute;left:0;bottom:0;height:2px;width:40%;background:var(--run);animation:slide 1.1s infinite}
@keyframes slide{from{left:-40%}to{left:100%}}
.dots{display:flex;flex-wrap:wrap;gap:2px;margin-top:8px}.dots i{width:9px;height:9px;border-radius:2px;background:var(--line)}
.dots i.pass{background:var(--pass)}.dots i.fail{background:var(--fail)}.dots i.skip,.dots i.unsupported{background:#c4c9d4}.dots i.error{background:#f59e0b}
.log{font:11.5px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace;max-height:170px;overflow:auto;background:#0f1522;color:#c8d1e0;border-radius:8px;padding:8px 10px}
.log .pass{color:#4ade80}.log .fail{color:#f87171}.log .skip{color:#94a3b8}.log .m{color:#93c5fd}
.tools{display:flex;gap:6px;align-items:center;margin-bottom:10px;flex-wrap:wrap}
.chip{border:1px solid var(--line);background:var(--card);border-radius:14px;padding:3px 10px;font-size:12px}.chip.on{background:var(--text);color:#fff;border-color:var(--text)}
.tools input{border:1px solid var(--line);border-radius:14px;padding:4px 10px;font:inherit;min-width:220px}
table.mx{border-collapse:separate;border-spacing:0;width:100%}
.mx th,.mx td{border-bottom:1px solid var(--line);padding:5px 8px;vertical-align:middle}
.mx thead th{position:sticky;top:0;background:var(--card);z-index:1;text-align:center;font-size:12px;border-bottom:2px solid var(--line)}
.mx thead th .sw{color:var(--mute);font-weight:400;font-size:11px}
.mx th.tt{text-align:left}.mx td.tt{max-width:620px}
.mx tr.suite td{background:#f2f5fb;font-weight:700;font-size:13px;padding-top:10px}
.mx tr.grp td{color:var(--mute);font-size:11.5px;background:#fafbfc}
.mx td.c{text-align:center;width:120px;cursor:default;font-weight:600}
.mx td.c.pass{color:var(--pass);background:var(--passbg)}.mx td.c.fail{color:var(--fail);background:var(--failbg);cursor:pointer}
.mx td.c.unsupported,.mx td.c.skip{color:var(--uns);background:var(--unsbg);cursor:pointer}.mx td.c.error{color:var(--err);background:var(--errbg);cursor:pointer}
.mx td.c.pending{color:#c4c9d4}.mx td.c.running{color:var(--run)}
.mx td.c .ms{font-weight:400;color:var(--mute);font-size:10.5px;margin-left:4px}
.mx td.sum{text-align:center;font-size:11px;font-weight:600;white-space:nowrap}
.anc{font:10.5px ui-monospace,Menlo,monospace;background:#eef1ff;color:#3946a8;border-radius:4px;padding:0 4px;margin-right:4px}
.why td{background:#fffdf7;padding:8px 12px}.why pre{margin:0;white-space:pre-wrap;font:11.5px/1.5 ui-monospace,Menlo,monospace;color:#5b3a00}
.empty{color:var(--mute);padding:30px;text-align:center}
.src{font:11px ui-monospace,Menlo,monospace;color:var(--mute)}
.stop{border:1px solid var(--line);background:var(--card);border-radius:8px;padding:6px 12px}
</style></head>
<body><div class="app">
<aside>
  <div class="brand"><i></i>fhirtone</div>
  <button class="newbtn" onclick="go('/')">+ New run</button>
  <div class="runs" id="runs"></div>
</aside>
<main><div class="wrap" id="main"></div></main>
</div>
<script>
const $ = s => document.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"})[c]);
const ST = ["pass","fail","unsupported","skip","error"];
const ICON = {pass:"✔",fail:"✘",unsupported:"–",skip:"○",error:"!",pending:"·",running:"…"};
const fmtT = s => s ? new Date(s).toLocaleString([], {month:"short",day:"numeric",hour:"2-digit",minute:"2-digit",second:"2-digit"}) : "";
const dur = (a,b) => { if(!a) return ""; const ms = (b?new Date(b):new Date()) - new Date(a); return ms<60000? (ms/1000).toFixed(1)+"s" : Math.floor(ms/60000)+"m "+Math.round(ms%60000/1000)+"s"; };
const bar = (c, total, cls="bar") => { const t = Math.max(total, 1); return '<div class="'+cls+'">'+ST.map(s => c[s] ? '<b class="'+s+'" style="width:'+(100*c[s]/t)+'%"></b>' : "").join("")+'</div>'; };

let state = { runs: [], view: null, es: null, filter: "all", q: "", open: new Set() };

function go(path){ history.pushState(null, "", path); route(); }
window.onpopstate = route;

async function loadRuns(){
  state.runs = await (await fetch("/api/runs")).json();
  const cur = location.pathname.startsWith("/run/") ? decodeURIComponent(location.pathname.slice(5)) : null;
  $("#runs").innerHTML = state.runs.length ? state.runs.map(r =>
    '<a class="run'+(r.id===cur?" on":"")+'" href="/run/'+encodeURIComponent(r.id)+'" onclick="event.preventDefault();go(this.getAttribute(\\'href\\'))">'+
    '<div class="t"><span>'+esc(fmtT(r.startedAt))+'</span><span class="badge '+r.status+'">'+r.status+'</span></div>'+
    '<div class="s">'+esc(r.suites.join(", "))+' × '+esc(r.servers.join(", "))+'</div>'+
    bar(r.counts, r.total)+'</a>').join("") : '<div class="empty">no runs yet</div>';
}

async function route(){
  if (state.es) { state.es.close(); state.es = null; }
  clearInterval(state.tick);
  await loadRuns();
  if (location.pathname.startsWith("/run/")) return showRun(decodeURIComponent(location.pathname.slice(5)));
  showNew();
}

// ---------------- new run ----------------
async function showNew(){
  $("#main").innerHTML = '<h1>New run</h1><div class="sub">loading registry…</div>';
  const cat = await (await fetch("/api/catalog")).json();
  const opt = (kind, e) => '<label class="opt"><input type="checkbox" name="'+kind+'" value="'+esc(e.id)+'" checked><div><div class="n">'+esc(e.id)+'</div><div class="d">'+esc(e.title)+'</div>'+
    '<div class="src">'+esc(e.repo.replace(/^git\\+/,""))+'#'+esc(e.ref||"main")+'</div>'+
    (kind==="server" ? '<div class="d">'+(e.url ? 'uses running instance '+esc(e.url) : 'will be started by fhirtone (docker)')+'</div>' : "")+'</div></label>';
  $("#main").innerHTML = '<h1>New run</h1><div class="sub">registry: <span class="src">'+esc(cat.registry || "none")+'</span>'+(cat.error?' — <b style="color:var(--fail)">'+esc(cat.error)+'</b>':"")+'</div>'+
    '<div class="card"><div class="pick"><div><h2>Suites</h2>'+cat.suites.map(e=>opt("suite",e)).join("")+'</div>'+
    '<div><h2>Servers</h2>'+cat.servers.map(e=>opt("server",e)).join("")+'</div></div>'+
    '<div style="margin-top:14px"><button class="go" id="go">Run</button></div></div>';
  $("#go").onclick = async () => {
    const pick = n => [...document.querySelectorAll('input[name='+n+']:checked')].map(i => i.value);
    $("#go").disabled = true;
    const { id } = await (await fetch("/api/runs", { method: "POST", headers: {"content-type":"application/json"}, body: JSON.stringify({ suites: pick("suite"), servers: pick("server") }) })).json();
    await new Promise(r => setTimeout(r, 400));
    go("/run/" + encodeURIComponent(id));
  };
}

// ---------------- one run ----------------
async function fetchRun(id){
  for (let i = 0; i < 20; i++) { const r = await fetch("/api/runs/"+encodeURIComponent(id)); if (r.ok) return r.json(); await new Promise(r => setTimeout(r, 300)); }
  return null;
}

async function showRun(id){
  const d = await fetchRun(id);
  if (!d) { $("#main").innerHTML = '<div class="empty">run not found</div>'; return; }
  state.view = { id, ...d, liveTests: {}, cellState: {}, log: [] };
  draw();
  if (d.info.status === "running") follow(id);
}

function follow(id){
  const es = new EventSource("/api/runs/"+encodeURIComponent(id)+"/events");
  state.es = es;
  let pending = false;
  const refresh = async () => { if (pending) return; pending = true; setTimeout(async () => { pending = false; const d = await fetchRun(id); if (d && state.view?.id === id) { Object.assign(state.view, d); draw(); loadRuns(); } }, 150); };
  es.onmessage = ev => {
    const e = JSON.parse(ev.data), v = state.view;
    if (!v || v.id !== id) return;
    if (e.type === "log") v.log.push({ cls: "m", text: e.msg });
    if (e.type === "test") { (v.liveTests[e.server+"|"+e.suite] ??= []).push(e); v.log.push({ cls: e.status, text: "["+e.server+"] "+e.suite+" · "+e.name }); }
    if (e.type === "cell") { v.cellState[e.server+"|"+e.suite] = e.state; if (e.state === "done") refresh(); }
    if (e.type === "done") refresh();
    drawLive();
  };
  es.addEventListener("end", () => { es.close(); refresh(); });
  state.tick = setInterval(() => { const el = $("#elapsed"); if (el && state.view) el.textContent = dur(state.view.info.startedAt, state.view.info.finishedAt); }, 1000);
}

function counts(results, f = () => true){ const c = {}; for (const r of results) if (f(r)) c[r.status] = (c[r.status]||0)+1; return c; }

function draw(){
  const v = state.view, info = v.info;
  const total = Object.values(v.plan).reduce((a,t) => a + t.length, 0) * (info.servers||[]).length;
  const c = counts(v.results);
  const running = info.status === "running";
  $("#main").innerHTML =
    '<div class="head"><div><h1>Run '+esc(fmtT(info.startedAt))+' <span class="badge '+esc(running?"running":info.status||"done")+'">'+esc(info.status||"done")+'</span></h1>'+
    '<div class="sub">'+esc(v.id)+' · <span id="elapsed">'+dur(info.startedAt, info.finishedAt)+'</span>'+(info.current?' · now: <b>'+esc(info.current)+'</b>':"")+'</div>'+
    (info.error?'<div style="color:var(--fail);margin-top:6px">'+esc(info.error)+'</div>':"")+'</div>'+
    (v.running?'<button class="stop" onclick="fetch(\\'/api/runs/'+encodeURIComponent(v.id)+'/stop\\',{method:\\'POST\\'})">Stop</button>':"")+'</div>'+
    '<div class="card"><div class="big"><div class="num">'+v.results.length+'<small>of '+total+' results</small></div>'+
    ST.filter(s=>s!=="skip"||c.skip).map(s => '<div class="num '+s+'">'+(c[s]||0)+'<small>'+s+'</small></div>').join("")+'</div>'+
    bar(c, total, "pbar")+'</div>'+
    '<div class="card"><h2>Servers × suites</h2><div class="cells" id="cells"></div></div>'+
    (running || v.log.length ? '<div class="card"><h2>Live</h2><div class="log" id="log"></div></div>' : "")+
    '<div class="card"><h2>Matrix</h2><div class="tools" id="tools"></div><div id="mx"></div></div>';
  drawLive(); drawTools(); drawMatrix();
}

function drawLive(){
  const v = state.view; if (!v) return;
  const info = v.info;
  const cells = [];
  for (const sv of info.servers || []) for (const su of info.suites || []) {
    const k = sv.id+"|"+su.id;
    const rs = v.results.filter(r => r.server===sv.id && r.suite===su.id);
    const live = v.liveTests[k] || [];
    const st = v.cellState[k] || (rs.length ? "done" : (info.current === sv.id+": "+su.id ? "running" : "pending"));
    const items = rs.length ? rs.map(r => r.status) : live.map(t => t.status);
    const c = {}; for (const s of items) c[s] = (c[s]||0)+1;
    cells.push('<div class="cell '+(st==="running"?"running":"")+'"><div class="k">'+esc(sv.id)+' · '+esc(su.id)+'</div>'+
      '<div class="v">'+(st==="pending"?"waiting":st==="running"?"running · "+items.length+" / "+su.tests:
        ST.filter(s=>c[s]).map(s=>c[s]+" "+s).join(" · "))+(sv.error?' <span style="color:var(--fail)">'+esc(sv.error)+'</span>':"")+'</div>'+
      '<div class="dots">'+Array.from({length: su.tests}, (_,i) => '<i class="'+(items[i]||"")+'"></i>').join("")+'</div></div>');
  }
  const el = $("#cells"); if (el) el.innerHTML = cells.join("") || '<div class="empty">planning…</div>';
  const lg = $("#log");
  if (lg) { lg.innerHTML = v.log.slice(-300).map(l => '<div class="'+l.cls+'">'+(l.cls==="m"?"":(ICON[l.cls]||"")+" ")+esc(l.text)+'</div>').join(""); lg.scrollTop = lg.scrollHeight; }
  // live marks in the matrix
  for (const [k, list] of Object.entries(v.liveTests)) for (const t of list) {
    const td = document.querySelector('td[data-k="'+CSS.escape(k+"|"+t.name)+'"]');
    if (td && td.classList.contains("pending")) { td.className = "c " + (t.status==="skip"?"unsupported":t.status); td.innerHTML = ICON[t.status==="skip"?"unsupported":t.status]; }
  }
}

function drawTools(){
  const f = state.filter;
  $("#tools").innerHTML = [["all","all"],["problems","fail / error"],["differs","differs between servers"],["unsupported","unsupported"]]
    .map(([k,l]) => '<button class="chip'+(f===k?" on":"")+'" onclick="state.filter=\\''+k+'\\';drawTools();drawMatrix()">'+l+'</button>').join("")+
    '<input placeholder="filter tests…" value="'+esc(state.q)+'" oninput="state.q=this.value;drawMatrix()">';
}

function drawMatrix(){
  const v = state.view, info = v.info, servers = (info.servers||[]);
  const by = new Map(v.results.map(r => [r.suite+"|"+r.test+"|"+r.server, r]));
  const q = state.q.toLowerCase();
  let html = '<table class="mx"><thead><tr><th class="tt">test</th>'+servers.map(s => '<th>'+esc(s.id)+'<div class="sw">'+esc([s.software?.name, s.software?.version].filter(Boolean).join(" ") || "")+'</div><div class="sw">FHIR '+esc(s.fhirVersion||"?")+'</div></th>').join("")+'</tr></thead><tbody>';
  let shown = 0;
  for (const su of info.suites || []) {
    const tests = (v.plan[su.id] || []).filter(t => {
      if (q && !t.id.toLowerCase().includes(q)) return false;
      const st = servers.map(s => by.get(su.id+"|"+t.id+"|"+s.id)?.status);
      if (state.filter === "problems") return st.some(x => x==="fail"||x==="error");
      if (state.filter === "differs") return new Set(st).size > 1;
      if (state.filter === "unsupported") return st.some(x => x==="unsupported");
      return true;
    });
    if (!tests.length) continue;
    html += '<tr class="suite"><td>'+esc(su.id)+' <span class="src">'+esc((su.source?.spec||"").replace(/^git\\+/,""))+' @ '+esc((su.source?.sha||"").slice(0,7))+'</span></td>'+
      servers.map(s => { const c = counts(v.results, r => r.suite===su.id && r.server===s.id); return '<td class="sum"><span style="color:var(--pass)">'+(c.pass||0)+'✔</span> <span style="color:var(--fail)">'+(c.fail||0)+'✘</span> <span style="color:var(--uns)">'+(c.unsupported||0)+'–</span>'+(c.error?' <span style="color:var(--err)">'+c.error+'!</span>':"")+'</td>'; }).join("")+'</tr>';
    let grp = "";
    for (const t of tests) {
      const g = [t.file, ...t.path].join(" › ");
      if (g !== grp) { html += '<tr class="grp"><td colspan="'+(servers.length+1)+'">'+esc(g)+'</td></tr>'; grp = g; }
      const title = esc(t.title).replace(/\\[([\\w.-]+)\\]\\s*/g, '<span class="anc">$1</span>');
      const name = [...t.path, t.title].join(" > ");
      html += '<tr><td class="tt">'+title+'</td>'+servers.map(s => {
        const r = by.get(su.id+"|"+t.id+"|"+s.id);
        const k = s.id+"|"+su.id+"|"+name;
        if (!r) return '<td class="c pending" data-k="'+esc(k)+'">'+ICON.pending+'</td>';
        const key = su.id+"|"+t.id+"|"+s.id;
        const clk = r.status !== "pass" ? ' onclick="toggle(\\''+esc(key.replace(/'/g,"\\\\'"))+'\\')"' : "";
        return '<td class="c '+r.status+'"'+clk+' title="'+esc(r.reason||r.message||"")+'">'+ICON[r.status]+(r.ms?'<span class="ms">'+r.ms+'ms</span>':"")+'</td>';
      }).join("")+'</tr>';
      for (const s of servers) {
        const key = su.id+"|"+t.id+"|"+s.id, r = by.get(key);
        if (r && state.open.has(key)) html += '<tr class="why"><td colspan="'+(servers.length+1)+'"><b>'+esc(s.id)+' · '+esc(r.status)+'</b><pre>'+esc([r.reason, r.message].filter(Boolean).join("\\n\\n"))+'</pre></td></tr>';
      }
      shown++;
    }
  }
  html += '</tbody></table>';
  $("#mx").innerHTML = shown ? html : '<div class="empty">'+(Object.keys(v.plan).length?"nothing matches":"planning…")+'</div>';
  drawLive();
}
function toggle(k){ state.open.has(k) ? state.open.delete(k) : state.open.add(k); drawMatrix(); }

route();
setInterval(() => { if (!state.es) loadRuns(); }, 5000);
</script></body></html>`;
