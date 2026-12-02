import { type Counts, type Store } from '../store';
import type { Status } from '../types';
import { project } from './project';

/** Current = newest recorded cell for each suite. History = only cells actually in that run. */
export async function serverCard(store: Store, server: string) {
  const view = await project(store,[server]);
  const col = view.cols[0];
  if (!col) return null;
  const totals: Counts = {}, reasons = new Map<string,number>();
  const failures = [];
  for (const r of view.results) {
    const s: Status = r.status;
    totals[s] = (totals[s] || 0) + 1;
    if (s === 'unsupported') { const why = r.reason || 'Reason not recorded'; reasons.set(why,(reasons.get(why) || 0)+1); }
    if (s === 'fail' || s === 'error') failures.push({suite:r.suite,test:r.test,status:s,message:r.message,runId:col.cells[r.suite].runId});
  }
  const history = new Map<string,{runId:string;at:string;version:string;suites:string[];counts:Counts}>();
  for (const c of await store.cells({server})) {
    let run = history.get(c.runId);
    if (!run) {run={runId:c.runId,at:c.finishedAt || c.startedAt,version:[c.software,c.softwareVersion].filter(Boolean).join(" ") || "Software not recorded" + (c.serverSha ? " · adapter " + c.serverSha.slice(0,7) : ""),suites:[],counts:{}};history.set(c.runId,run);}
    run.suites.push(c.suite);
    for (const [s,n] of Object.entries(c.counts)) run.counts[s as Status]=(run.counts[s as Status]||0)+n;
  }
  return {server,totals,suites:Object.keys(col.cells),reasons:[...reasons].sort((a,b)=>b[1]-a[1]),failures,history:[...history.values()]};
}
