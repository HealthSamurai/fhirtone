import { afterAll,beforeAll,expect,test } from 'bun:test';
import { appendFileSync,mkdtempSync,rmSync,writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { runInNewContext } from 'node:vm';
import { fileStore } from '../store/files';
import { renderStatic,renderSnapshot } from './static';
import type { RunData } from '../store';

const dir=mkdtempSync(join(tmpdir(),'fhirtone-report-test-')),store=fileStore(join(dir,'reports'));
const source={dir,spec:'.'}, at='2026-01-01T10:00:00Z';
const body='</script><img src=x onerror="void 0">';
const sample:RunData={info:{runId:'one',startedAt:at,fhirtone:'test',suites:[{id:'crud',framework:'native',source,tests:1,spec:{canonical:'https://example.org/spec',version:'R4'}}],servers:[{id:'alpha',source}]},
  cells:[{runId:'one',suite:'crud',server:'alpha',startedAt:at,counts:{fail:1}}],
  plan:{crud:[{id:'read',title:'[3.1] read',anchors:['3.1'],file:'suite.ts',path:[]}]},results:[{suite:'crud',server:'alpha',test:'read',anchors:['3.1'],status:'fail',ms:3,message:body,exchanges:[{method:'GET',url:'http://example.test?access_token=secret-URL',ms:2,reqHeaders:{Authorization:'secret-header'},resBody:body+'x'.repeat(5000)}]}]};
let proc:ReturnType<typeof Bun.spawn>,url:string;
beforeAll(async()=>{
  const config=join(dir,'config.ts');writeFileSync(config,'export default {out:"reports",store:"files"}');
  const p=Bun.spawn([process.execPath,join(import.meta.dir,'../cli.ts'),'ui','--config',config,'--port','0','--host','127.0.0.1'],{stdout:'pipe',stderr:'inherit'});proc=p;
  const reader=p.stdout.getReader();const first=await reader.read();reader.releaseLock();
  url=new TextDecoder().decode(first.value).match(/http:\/\/127\.0\.0\.1:\d+/)![0];
});
afterAll(async()=>{proc?.kill();await proc?.exited;rmSync(dir,{recursive:true,force:true});});
test('empty store and missing resources have usable responses',async()=>{
  expect(await (await fetch(url+'/api/runs')).json()).toEqual([]);
  expect((await (await fetch(url+'/api/results')).json() as {cols:unknown[]}).cols).toEqual([]);
  for(const path of ['/missing','/api/runs/missing','/api/runs/missing/events','/api/server/absent','/api/test?suite=a&test=b']) expect((await fetch(url+path)).status).toBe(404);
  expect(await (await fetch(url+'/missing')).text()).toContain('Page not found');
});
test('one corrupt record does not erase its neighbours; server endpoints agree',async()=>{
  await store.saveRun(sample.info);await store.savePlan('one',sample.plan);await store.saveCell(sample.cells[0]);
  appendFileSync(join(dir,'reports/one/results.ndjson'),'broken\n');await store.addResults('one',sample.results);appendFileSync(join(dir,'reports/one/results.ndjson'),'{"test":');
  const summary=await(await fetch(url+'/api/results')).json() as any;expect(summary.results).toHaveLength(1);expect(summary.results[0].exchanges).toBeUndefined();expect(summary.suites.crud.canonical).toBe('https://example.org/spec');
  const detail=await(await fetch(url+'/api/test?suite=crud&test=read')).text();expect(detail).not.toContain('secret-header');expect(detail).not.toContain('secret-URL');expect(JSON.parse(detail).cols[0].result.exchanges[0].resBody).toContain(body);
  const card=await(await fetch(url+'/api/server/alpha')).json() as any;expect(card.totals).toEqual({fail:1});expect(card.history[0].runId).toBe('one');expect(card.failures[0].test).toBe('read');
});
test('offline output has no external assets, safely embeds hostile bodies and renders them as text',async()=>{
  const html=await renderStatic(sample);expect(html).not.toMatch(/<(?:script|img|link|iframe)\b[^>]*\b(?:src|href)=["'](?:https?:)?\/\//i);expect(html).not.toMatch(/@import\s|url\(\s*["']?https?:/i);expect(html).not.toContain(body);expect(html).not.toContain('secret-header');expect(html).not.toContain('secret-URL');expect(html).toContain('[truncated:');
  const data=JSON.parse(html.match(/id="report">(.*?)<\/script>/s)![1]);const shared=await Bun.file(join(import.meta.dir,'shared.js')).text();const block=runInNewContext(shared+'\ncallBlock(x,0,1,false)',{x:data.evidence[0].exchanges[0]});expect(block).not.toContain('<img');expect(block).toContain('&lt;img');
});
test('latest snapshot keeps the newest cell for each server instead of only one run',async()=>{
  const second=structuredClone(sample);second.info.runId='two';second.info.servers[0].id='beta';second.cells[0]={...second.cells[0],runId:'two',server:'beta'};second.results[0].server='beta';
  const output=await renderSnapshot({cells:async()=>[...second.cells,...sample.cells],getRun:async id=>id==='two'?second:sample});const data=JSON.parse(output.match(/id="report">(.*?)<\/script>/s)![1]);expect(data.view.servers).toEqual(['alpha','beta']);expect(data.evidence.length).toBe(2);
});
