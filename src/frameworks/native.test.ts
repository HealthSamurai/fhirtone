import { expect, test } from 'bun:test';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { nativeFramework } from './native';
import { FHIRServer } from '../server';

class Stub extends FHIRServer {
  async fetch(_input: RequestInfo | URL, _init?: RequestInit): Promise<Response> { return Response.json({}); }
}

async function runNative(source: string, inst = new Stub(), baseUrl = 'http://localhost') {
  const dir = mkdtempSync(join(tmpdir(), 'fhirtone-native-'));
  try {
    writeFileSync(join(dir, 'suite.ts'), source);
    writeFileSync(join(dir, 'data.ndjson'), ['Organization', 'Patient'].map(resourceType => JSON.stringify({ resourceType, id: 'test' })).join('\n'));
    return await nativeFramework.run({
      suite: { dir, id: 'example', framework: 'native', source: { dir, spec: '.' } },
      server: { dir, id: 'stub', baseUrl, fhirVersion: '4.0.1', caps: { interactions: {}, searchParams: {}, operations: [] } },
      runId: 'run', workDir: dir, inst,
    });
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

test('generated IDs do not collide across contexts or suite cells', async () => {
  const source = `export default { fixtures: { first: { setup: ctx => ctx.gen.uid() } }, tests: {
    a: { title: 'a', fixtures: ['first'], test: ctx => { ctx.log(ctx.fixtures.first); ctx.log(ctx.gen.uid()); } },
    b: { title: 'b', test: ctx => ctx.log(ctx.gen.uid()) },
  } }`;
  const ids = [...await runNative(source), ...await runNative(source)].flatMap(r => r.message?.split('\n') ?? []);
  expect(ids).toHaveLength(6);
  expect(new Set(ids).size).toBe(6);
});

test('readOnly auditing survives the evidence cap and checks the requested path', async () => {
  const results = await runNative(`export default { config: { json: false }, tests: {
    late: { title: 'late', readOnly: true, test: async ctx => {
      for (let i=0; i<200; i++) await ctx.server.fetch('metadata');
      await ctx.server.fetch('Patient', {method:'POST'});
    } },
    query: { title: 'query', readOnly: true, test: ctx => ctx.server.fetch('Patient?value=/_search', {method:'POST'}) },
    search: { title: 'search', readOnly: true, test: ctx => ctx.server.fetch('Patient/_search?x=1', {method:'POST'}) },
  } }`);
  expect(results.map(r => r.status)).toEqual(['fail', 'fail', 'pass']);
  expect(results[0].exchanges).toHaveLength(200);
});

test('native timeouts abort in-flight HTTP and stop late calls reaching the adapter', async () => {
  const signals: (AbortSignal | null | undefined)[] = [];
  const server = new Stub();
  server.fetch = async (_, init) => { signals.push(init?.signal); return Response.json({}); };
  const results = await runNative(`export default { tests: {
    slow: { title: 'slow', timeoutMs: 40, test: async ctx => {
      await ctx.server.fetch('metadata', {signal: new AbortController().signal});
      await new Promise(resolve => ctx.signal.addEventListener('abort', resolve, {once:true}));
      await ctx.server.fetch('Patient', {method:'POST'});
    } },
    own: { title: 'own', test: async ctx => { const ac = new AbortController(); await ctx.server.fetch('metadata', {signal: ac.signal}); ac.abort(); } },
  } }`, server);
  expect(results.map(r => r.status)).toEqual(['fail', 'pass']);
  expect(signals.map(s => s?.aborted)).toEqual([true, true]);
});

test('readOnly suites work with adapters that own URL resolution and expose no base field', async () => {
  const results = await runNative(`export default { tests: {
    read: { title: 'read', readOnly: true, test: ctx => ctx.server.fetch('metadata') },
    search: { title: 'search', readOnly: true, test: ctx => ctx.server.fetch('_search', {method:'POST'}) },
    write: { title: 'write', readOnly: true, test: ctx => ctx.server.fetch('Patient', {method:'POST'}) },
  } }`, new Stub(), '');
  expect(results.map(r => [r.status, r.reason])).toEqual([['pass', undefined], ['pass', undefined], ['fail', 'readOnly test wrote']]);
});

test('cleanup includes successful import updates and deduplicates ids; keep and cleanup:false opt out', async () => {
  const server = new Stub();
  const deleted: string[] = [];
  server.fetch = async (input, init) => {
    if (init?.method === 'DELETE') deleted.push(String(input));
    return Response.json({}); // no Location or 201 evidence
  };
  const source = `export default { fixtures: { f: { import: ['data.ndjson', 'data.ndjson'] } }, tests: {
    a: { title: 'read', fixtures:['f'], test() {} }
  } }`;
  const keep = process.env.FHIRTONE_KEEP;
  try {
    delete process.env.FHIRTONE_KEEP;
    expect((await runNative(source, server))[0].status).toBe('pass');
    expect(deleted).toEqual(['Patient/test', 'Organization/test']);
    deleted.length = 0;
    await runNative(source.replace('fixtures:', 'cleanup:false, fixtures:'), server);
    process.env.FHIRTONE_KEEP = '1';
    await runNative(source, server);
    expect(deleted).toEqual([]);
  } finally { if (keep === undefined) delete process.env.FHIRTONE_KEEP; else process.env.FHIRTONE_KEEP = keep; }
});
