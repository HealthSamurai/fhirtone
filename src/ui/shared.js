const $ = s => document.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const ST = ["pass", "fail", "unsupported", "skip", "error"];
const ICON = { pass: "✔", fail: "✘", unsupported: "–", skip: "○", error: "!" };
const WORD = { pass: "passed", fail: "failed", unsupported: "not supported", skip: "skipped", error: "error" };
const link = (href, html, cls = "") => '<a class="' + cls + '" href="' + esc(location.protocol === 'file:' ? '#' + href : href) + '" data-go>' + html + '</a>';
function whyBlock(r) {
  if (!r) return '<div class="why skip"><div class="head">Not run</div>This server has no result for this suite in the chosen run.</div>';
  if (r.status === "pass") return '<div class="why pass"><div class="head">✔ Passed in ' + esc(r.ms) + ' ms</div></div>';
  if (r.status === "unsupported") return '<div class="why unsupported"><div class="head">Not supported by this server</div>' + esc(r.reason || "") + '<div class="mute" style="margin-top:6px">The test was not run: it asks for a capability the server does not declare in its CapabilityStatement.</div></div>';
  const m = (r.message || "(no message)").replace(/\n\s+at .*$/gm, "").trim();
  const html = esc(m).replace(/^(Expected:.*)$/m, '<span class="exp">$1</span>').replace(/^(Received:.*)$/m, '<span class="rec">$1</span>');
  return '<div class="why ' + esc(r.status) + '"><div class="head">✘ ' + (r.status === "error" ? "Error" : "Failed") + (r.ms ? ' after ' + esc(r.ms) + ' ms' : "") + '</div><pre>' + html + '</pre></div>';
}

const pretty = (body, headers) => {
  if (!body) return '<span class="mute">(empty)</span>';
  try { return esc(JSON.stringify(JSON.parse(body), null, 2)); } catch { return esc(body); }
};
const bodyBlock = body => {
  const html=pretty(body), lines=html.split('\n');
  if(lines.length<=20 && html.length<=2600)return `<pre>${html}</pre>`;
  return `<pre>${lines.slice(0,20).join('\n').slice(0,2600)}…</pre><details><summary>Show full recorded body</summary><pre>${html}</pre></details>`;
};
const hdrs = h => { const e = Object.entries(h || {}); return e.length ? '<details class="hd"><summary>headers (' + e.length + ')' + (h["content-type"] ? " · " + esc(h["content-type"]) : "") + (h.etag ? " · etag " + esc(h.etag) : "") + (h.location ? " · location " + esc(h.location) : "") + '</summary><pre>' + e.map(([k, v]) => esc(k) + ": " + esc(v)).join("\n") + '</pre></details>' : ""; };

function callBlock(x, i, n, failed) {
  const cls = !x.status ? "bad" : x.status < 300 ? "ok" : x.status < 400 ? "redir" : "bad";
  const u = x.url.replace(/^https?:\/\/[^/]+/, "");
  const open = failed && i === n - 1;
  return '<details class="call"' + (open ? " open" : "") + '><summary>' + (x.note ? '<span class="note">' + esc(x.note) + '</span>' : '') + '<span class="m">' + esc(x.method) + '</span><span class="u" title="' + esc(x.url) + '">' + esc(u) + '</span>' +
    '<span class="s ' + cls + '">' + esc(x.status ?? "no response") + '</span><span class="mute mono">' + esc(x.ms) + ' ms</span></summary>' +
    '<div class="io"><div><h4>Request</h4>' + hdrs(x.reqHeaders) + bodyBlock(x.reqBody) + '</div>' +
    '<div><h4>Response</h4>' + (x.error ? '<pre style="color:var(--fail)">' + esc(x.error) + '</pre>' : hdrs(x.resHeaders) + bodyBlock(x.resBody)) + '</div></div></details>';
}

