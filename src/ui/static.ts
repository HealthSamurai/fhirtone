import { join } from 'node:path';
import type { RunData, Store } from '../store';
import { project } from './project';
import { reportJson } from './privacy';

// Keep exports portable: include exchanges for failures/errors only and cap individual bodies.
const bounded = (s?: string) => s && s.length > 4096 ? `${s.slice(0,4096)}\n… [truncated: ${s.length-4096} characters omitted]` : s;
export const renderStatic = (run: RunData) => renderSnapshot({cells: async()=>run.cells,getRun:async()=>run},run.info.runId);
export async function renderSnapshot(store: Pick<Store,'cells'|'getRun'>,id='latest') {
  const view = await project(store,[]);
  const included = new Map<string,Set<string>>();
  for(const col of view.cols) for(const c of Object.values(col.cells)) {
    if(!included.has(c.runId)) included.set(c.runId,new Set());
    included.get(c.runId)!.add(JSON.stringify([c.server,c.suite]));
  }
  const evidence=[];
  for(const [runId,keys] of included) {
    const run=await store.getRun(runId);
    for(const r of run?.results||[]) if(keys.has(JSON.stringify([r.server,r.suite])) && (r.status==='fail'||r.status==='error')) evidence.push({...r,message:bounded(r.message),exchanges:r.exchanges?.map(x=>({...x,reqBody:bounded(x.reqBody),resBody:bounded(x.resBody)}))});
  }
  const git=Bun.spawnSync(['git','-C',import.meta.dir,'rev-parse','--short','HEAD'],{stderr:'ignore'});
  const payload = reportJson({id,generated:new Date().toISOString(),commit:git.success?git.stdout.toString().trim():'unknown',runs:[...included.keys()],view:{servers:view.servers,cols:view.cols.map(({key,server})=>({key,server})),suites:Object.fromEntries(Object.entries(view.suites).map(([id,{canonical,plan}])=>[id,{canonical,plan}])),results:view.results.map(({message,...r})=>r)},evidence}).replace(/</g,'\\u003c');
  const [css,...js]=await Promise.all(['app.css','shared.js','spec.js','offline.js'].map(name=>Bun.file(join(import.meta.dir,name)).text()));
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>fhirtone · Portable report</title><style>${css}</style></head><body><header><a class="brand" href="#/results">fhirtone</a></header><main></main><script type="application/json" id="report">${payload}</script><script>${js.join('\n')}</script></body></html>`;
}
