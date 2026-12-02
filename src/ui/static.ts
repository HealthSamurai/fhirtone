import { join } from 'node:path';
import type { RunData } from '../store';
import { project } from './project';
import { redactHeaders } from '../http';

// Keep exports portable: include exchanges for failures/errors only and cap individual bodies.
const bounded = (s?: string) => s && s.length > 4096 ? `${s.slice(0,4096)}\n… [truncated: ${s.length-4096} characters omitted]` : s;
export async function renderStatic(run: RunData) {
  const view = await project({cells: async()=>run.cells,getRun:async()=>run},[]);
  const evidence = run.results.filter(r=>r.status==='fail'||r.status==='error').map(r=>({...r,message:bounded(r.message),exchanges:r.exchanges?.map(x=>({...x,reqHeaders:redactHeaders(x.reqHeaders || {}),resHeaders:redactHeaders(x.resHeaders || {}),reqBody:bounded(x.reqBody),resBody:bounded(x.resBody)}))}));
  const payload = JSON.stringify({id:run.info.runId,view,evidence}).replace(/</g,'\\u003c');
  const [css,...js]=await Promise.all(['app.css','shared.js','spec.js','offline.js'].map(name=>Bun.file(join(import.meta.dir,name)).text()));
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>fhirtone · Portable report</title><style>${css}</style></head><body><header><a class="brand" href="#/results">fhirtone</a></header><main></main><script type="application/json" id="report">${payload}</script><script>${js.join('\n')}</script></body></html>`;
}
