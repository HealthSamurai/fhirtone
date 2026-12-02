// Shared by the HTTP UI and the portable report. Only expanded sections mount test rows.
function drawSpec(d, searchParams = location.search, offline = false) {
  const q = new URLSearchParams(searchParams), suite = q.get('suite'), section = q.get('section');
  const server = q.get('server'), status = q.get('status') || '', search = (q.get('q') || '').toLowerCase();
  const cols = d.cols.filter(c => !server || c.server === server);
  const by = new Map(d.results.map(r => [JSON.stringify([r.suite, r.test, r.col]), r]));
  const change = patch => {
    const next = new URLSearchParams(q);
    for (const [k,v] of Object.entries(patch)) v ? next.set(k,v) : next.delete(k);
    return '/results?' + next;
  };
  const select = (name,label,values,current) => `<label>${label}<select name="${name}"><option value="">All</option>${values.map(v => `<option${v===current?' selected':''}>${esc(v)}</option>`).join('')}</select></label>`;
  const names = Object.keys(d.suites).sort();
  let html = `<form class="spec-tools">${select('suite','Suite',names,suite)}${select('server','Server',d.servers,server)}${select('status','Outcome',ST,status)}<label>Test title<input name="q" value="${esc(q.get('q'))}"></label><button class="btn">Apply</button>${link('/results','Reset')}</form>`;
  let shown = 0;
  for (const id of names) {
    if (suite && suite !== id) continue;
    const meta = d.suites[id], groups = new Map();
    const tests = new Map(meta.plan.map(t => [t.id,t]));
    for (const r of d.results) if (r.suite === id && !tests.has(r.test)) tests.set(r.test,{id:r.test,title:r.test,anchors:r.anchors});
    for (const t of tests.values()) {
      if (!`${t.title} ${t.id}`.toLowerCase().includes(search)) continue;
      const outcomes = cols.map(c => by.get(JSON.stringify([id,t.id,c.key]))?.status);
      if (status && !outcomes.includes(status)) continue;
      for (const a of new Set(t.anchors?.length ? t.anchors : ['Other'])) {
        if (!groups.has(a)) groups.set(a,[]);
        groups.get(a).push({t,outcomes});
      }
    }
    if (!groups.size || !cols.length) continue;
    shown++;
    html += `<section class="card"><h2>${esc(id)}</h2><div class="scroll-x"><table class="spec-table"><thead><tr><th>Specification section</th>${cols.map(c=>`<th scope="col">${offline?esc(c.server):link('/server/'+encodeURIComponent(c.server),esc(c.server))}${c.runId?`<small>${esc(c.runId)}</small>`:''}</th>`).join('')}</tr></thead><tbody>`;
    for (const [anchor,rows] of [...groups].sort(([a],[b]) => a==='Other'?1:b==='Other'?-1:a.localeCompare(b,'en',{numeric:true}))) {
      const expanded = suite === id && section === anchor;
      const doc = anchor !== 'Other' && /^https?:\/\//i.test(meta.canonical || '') ? `<a href="${esc(meta.canonical.split('#')[0]+'#'+encodeURIComponent(anchor))}">Spec ↗</a>` : '';
      html += `<tr><th scope="row">${link(change({suite:id,section:expanded?'':anchor}),`${expanded?'▾':'▸'} ${esc(anchor)}`)}<small>${rows.length} test${rows.length===1?'':'s'}${doc?' · '+doc:''}</small></th>`;
      cols.forEach((c,i) => {
        const outcomes=rows.map(r=>r.outcomes[i]).filter(Boolean), applicable=outcomes.filter(s=>['pass','fail','error'].includes(s)), n=applicable.length, p=applicable.filter(s=>s==='pass').length;
        const unsupported=outcomes.filter(s=>s==='unsupported').length, skip=outcomes.filter(s=>s==='skip').length, pct=Math.round(100*p/n);
        html += `<td>${n?`<b class="rate ${pct>=90?'good':pct>=50?'mixed':'poor'}">${pct}%</b><small>${p} / ${n} applicable</small>`:unsupported?'Not supported':skip?'Skipped':'Not run'}${unsupported?`<small><span aria-hidden="true">–</span> ${unsupported} unsupported</small>`:''}${skip?`<small>○ ${skip} skipped</small>`:''}</td>`;
      });
      html+='</tr>';
      if(expanded) for(const {t,outcomes} of rows) {
        const detail = c => '/test?' + new URLSearchParams({suite:id,test:t.id,pick:cols.map(c=>c.key).join(','),...(c?{col:c.key}:{})});
        html+=`<tr class="test-row"><th>${link(detail(),esc(t.title.replace(/\[([\w.-]+)\]\s*/g,'')))+ (t.anchors||[]).filter(a=>a!==anchor).map(a=>` <span class="anc">${esc(a)}</span>`).join('')}</th>${outcomes.map((s,i)=>`<td>${s?link(detail(cols[i]),`<span class="n ${esc(s)}"><span aria-hidden="true">${esc(ICON[s])}</span> ${esc(WORD[s] || s)}</span>`):'Not run'}</td>`).join('')}</tr>`;
      }
    }
    html+='</tbody></table></div></section>';
  }
  $('#spec').innerHTML = html + (shown?'':`<p class="empty">${names.length?'No tests match these filters.':'No recorded results. Run a suite to see coverage.'}</p>`);
  $('.spec-tools').onsubmit = e => {e.preventDefault();go(change({...Object.fromEntries(new FormData(e.target)),section:''}));};
}
