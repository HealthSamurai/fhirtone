// Hash routes work on file:// without a server or a special browser flag.
const data = JSON.parse(document.querySelector('#report').textContent);
const go = href => { location.hash = href; };
function offlineRoute() {
  const url = new URL(location.hash.slice(1) || '/results','http://report.invalid');
  const q=url.searchParams;
  if (url.pathname==='/test') {
    const suite=q.get('suite'), test=q.get('test'), focus=q.get('col'), pick=(q.get('pick')||'').split(',');
    const rows=data.view.results.filter(r=>r.suite===suite && r.test===test && (!pick[0] || pick.includes(r.col)));
    const r=rows.find(r=>r.col===focus)||rows.find(r=>['fail','error'].includes(r.status))||rows[0];
    const evidence = data.evidence.find(x=>x.suite===suite && x.test===test && x.server===r?.col);
    const calls=evidence?.exchanges||[];
    $('main').innerHTML=`${link('/results?'+new URLSearchParams({suite}),'← Specification coverage')}<h1>${esc(test)}</h1><p>${esc(suite)}</p><nav class="tools">${rows.map(x=>link('/test?'+new URLSearchParams({suite,test,col:x.col}),esc(x.col)+' · '+esc(WORD[x.status]),'btn')).join('')}</nav><h2>${esc(r?.col)}</h2>${whyBlock(evidence||r)}<h2>HTTP calls (${calls.length})</h2>${calls.map((x,i)=>`<details data-call="${i}"><summary>${esc(x.method)} ${esc(x.url)} · ${esc(x.status||'no response')}</summary></details>`).join('') || '<p>No failure exchanges included.</p>'}`;
    document.querySelectorAll('[data-call]').forEach(el=>el.addEventListener('toggle',()=>{if(!el.open||el.children.length>1)return;const template=document.createElement('template');template.innerHTML=callBlock(calls[Number(el.dataset.call)],0,1,false);el.append(template.content.querySelector('.io'));}));
  } else {
    $('main').innerHTML=`<div class="eyebrow">Portable conformance report</div><h1>Specification coverage</h1><p>Run ${esc(data.id)} · Pass rates exclude unsupported and skipped tests. Multi-anchor tests appear in each cited section.</p><details class="card"><summary>Snapshot · ${esc(data.servers?.length || data.view.servers.length)} servers · ${esc(data.generated)}</summary><p>fhirtone ${esc(data.commit)} · ${esc(data.view.servers.join(', '))}</p><p>Runs: ${esc(data.runs.join(', '))}</p></details><div id="spec"></div><section class="card"><h2>Failures and errors</h2>${data.evidence.map(r=>`<p>${link('/test?'+new URLSearchParams({suite:r.suite,test:r.test,col:r.server}),esc(r.server+' · '+r.suite+' / '+r.test))}</p>`).join('')||'No failures or errors.'}</section>`;
    drawSpec(data.view,url.search,true);
  }
  window.scrollTo(0,0);
}
window.addEventListener('hashchange',offlineRoute);
offlineRoute();
