import { expect, test } from 'bun:test';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { nativeFramework, specUrl } from './native';
import { anchorsOf } from '../junit';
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
    if (init?.method === 'POST') return Response.json({ resourceType: 'Bundle', type: 'transaction-response',
      entry: JSON.parse(String(init.body)).entry.map(() => ({ response: { status: '200 OK' } })) }); // updates: no Location or 201 evidence
    return Response.json({});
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

test('a 200 transaction envelope does not hide a failed or missing import entry', async () => {
  const source = `export default { fixtures: { f: { import: ['data.ndjson'] } }, tests: {
    a: { title: 'read', fixtures:['f'], test() { throw new Error('test should not run'); } }
  } }`;
  const invalid = { status: '400', outcome: { resourceType: 'OperationOutcome', issue: [{ details: { text: 'Invalid id' } }] } };
  for (const [entries, reason] of [
    [[{ response: { status: '200' } }, { response: invalid }], 'import PUT Patient/test: 400 — Invalid id'],
    [[{ response: { status: '200' } }], 'expected a transaction-response with 2 entries'],
  ] as const) {
    const server = new Stub();
    const methods: string[] = [];
    server.fetch = async (_, init) => {
      methods.push(init!.method!);
      return Response.json({ resourceType: 'Bundle', type: 'transaction-response', entry: entries });
    };
    const [result] = await runNative(source, server);
    expect(result.status).toBe('error');
    expect(result.reason).toContain(reason);
    expect(methods).toEqual(['POST']); // failed transaction: no reads or cleanup deletes
  }
});

test('ctx.test is the running test as declared: id, meta and its own data without the suite data', async () => {
  const source = `export default { data: { shared: 1 }, tests: {
    'view.basic': { title: 'basic view', spec: 'view.html#basic', features: [], tags: ['engine'], readOnly: true,
      data: { view: { resource: 'Patient' }, expect: [{ id: 'pt1' }] },
      test: ctx => { ctx.log(JSON.stringify(ctx.test)); ctx.log(JSON.stringify(ctx.data)); ctx.log(String(Object.isFrozen(ctx.test))); } },
  } }`;
  const [r] = await runNative(source);
  expect(r.status).toBe('pass');
  const [info, data, frozen] = r.message!.split('\n');
  expect(JSON.parse(info!)).toEqual({ id: 'view.basic', title: 'basic view', spec: 'view.html#basic', quote: [], features: [], tags: ['engine'], fixtures: [], readOnly: true, after: [], data: { view: { resource: 'Patient' }, expect: [{ id: 'pt1' }] } });
  expect(JSON.parse(data!)).toEqual({ shared: 1, view: { resource: 'Patient' }, expect: [{ id: 'pt1' }] });
  expect(frozen).toBe('true');
});

test('ok never hands a null body to a typed suite', async () => {
  const server = new Stub();
  server.fetch = async () => new Response(null, { status: 204 });
  const results = await runNative(`export default {tests: {
    empty: {title:'empty', test:async ctx => ctx.ok(await ctx.server.delete('Patient','one'))},
    status: {title:'status', test:async ctx => ctx.match(await ctx.server.delete('Patient','two'), {status:204})}
  }}`, server);
  expect(results.map(r => r.status)).toEqual(['error', 'pass']);
  expect(results[0].reason).toContain('expected a JSON response body');
});

test('a fixture does not expose a created resource without a logical id', async () => {
  const results = await runNative(`export default {fixtures:{chart:{resources:{pt:{resourceType:'Patient'}}}}, tests:{
    use: {title:'use', fixtures:['chart'], test:() => { throw Error('unreachable'); }}
  }}`);
  expect(results[0].status).toBe('error');
  expect(results[0].reason).toContain('neither an id nor a Location');
});

test('native match failure reports every path, with the mismatch count', async () => {
  const [result] = await runNative(`export default { tests: { check: { title: 'check', test: ctx =>
    ctx.match({status: 201, body: {id: 7}}, {status: 200, body: {id: ctx.is.Id}}) } } }`);
  expect(result.status).toBe('fail');
  expect(result.message?.split('\n').slice(0, 3)).toEqual([
    'match: 2 mismatches', '  status: expected 200, got 201', '  body.id: expected is.Id, got 7',
  ]);
});

test('a rule link and a title anchor are separate: spec resolves against the canonical, anchors come from [..] in the title', () => {
  const suite = { spec: { canonical: 'http://hl7.org/fhir/R4', version: '4.0.1' } };
  expect(specUrl(suite, 'http.html#read')).toBe('http://hl7.org/fhir/R4/http.html#read');
  expect(specUrl(suite, undefined, 'search.html')).toBe('http://hl7.org/fhir/R4/search.html');            // case-level spec
  expect(specUrl(suite, 'https://build.fhir.org/ig/x/y/z.html#a')).toBe('https://build.fhir.org/ig/x/y/z.html#a');
  expect(specUrl({}, 'http.html#read')).toBe('http.html#read');
  expect(specUrl(suite)).toBeUndefined();
  // Anchors are section numbers or hyphenated requirement ids; a bare word is a title, not an anchor.
  expect(anchorsOf('[3.1.0.2] read of an unknown id returns 404')).toEqual(['3.1.0.2']);
  expect(anchorsOf('[exp-6] export') ).toEqual(['exp-6']);
  expect(anchorsOf('[read] unknown id')).toEqual([]);
});

test('ctx.fns: a suite helper call is a step, and the HTTP calls made inside it point at it', async () => {
  const results = await runNative(`
    const fns = {
      ping: async (ctx, path) => { await ctx.server.fetch(path); return ctx.fns.twice(2); },
      twice: (ctx, n) => n * 2,
      boom: async ctx => { await ctx.server.fetch('metadata'); throw new Error('no'); },
    };
    export default { fns, tests: {
      a: { title: 'a', test: async ctx => { await ctx.server.fetch('Patient'); ctx.expect(await ctx.fns.ping('metadata')).toBe(4); ctx.expect(ctx.fns.twice(3)).toBe(6); } },
      b: { title: 'b', test: async ctx => { await ctx.fns.boom(); } },
    } }`);
  expect(results[0].status).toBe('pass');
  expect(results[0].steps).toEqual([
    { name: 'ping', args: '["metadata"]', result: '4', ms: expect.any(Number) },
    { name: 'twice', args: '[3]', result: '6', ms: expect.any(Number) },
  ]);
  expect(results[0].exchanges!.map(x => x.step)).toEqual([undefined, 0]);
  expect(results[1].status).toBe('fail');
  expect(results[1].steps).toEqual([{ name: 'boom', args: '[]', error: 'no', ms: expect.any(Number) }]);
  expect(results[1].exchanges!.map(x => x.step)).toEqual([0]);
});

test('level is part of ctx.test and of the plan', async () => {
  const [r] = await runNative(`export default { tests: {
    a: { title: 'a', level: 'SHOULD', test: ctx => ctx.log(ctx.test.level) },
  } }`);
  expect(r.status).toBe('pass');
  expect(r.message).toBe('SHOULD');
});
