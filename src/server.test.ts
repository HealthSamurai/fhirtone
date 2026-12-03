import { expect, test } from 'bun:test';
import { FHIRServer } from './server';
import crud from '../suites/fhir-r4/cases/crud';

class Stub extends FHIRServer {
  calls: string[] = [];
  async fetch(input: RequestInfo | URL, _init?: RequestInit): Promise<Response> {
    this.calls.push(String(input));
    return Response.json({});
  }
}

test('type-history truncate can remove a live chart without a cascade', async () => {
  const server = new Stub();
  const live = new Map([['Patient', []], ['Encounter', ['Patient']], ['Observation', ['Patient', 'Encounter']]]);
  server.fetch = async (input, init) => {
    const [type] = String(input).split(/[/?]/);
    if (init?.method === 'GET') return Response.json({ entry: live.has(type) ? [{ resource: { id: 'one' } }] : [] });
    if (init?.method === 'DELETE') {
      if ([...live.values()].some(refs => refs.includes(type))) return new Response(null, { status: 409 });
      live.delete(type);
    }
    return new Response(null, { status: 204 });
  };
  await server.truncate(crud.fixtures!['empty-patients'].truncate);
  expect(live.size).toBe(0);
});

test('fixture imports reject missing sources and invalid PUT identities', async () => {
  const server = new Stub();
  const source = Bun.serve({ port: 0, hostname: '127.0.0.1', fetch: r => new URL(r.url).pathname === '/404' ? new Response(null, { status: 404 }) : Response.json({ resourceType: 'Patient' }) });
  try {
    await expect(server.import([new URL('/404', source.url).href])).rejects.toThrow('HTTP 404');
    await expect(server.import([source.url.href])).rejects.toThrow('expected a resourceType and FHIR id');
    await expect(server.import([source.url.href, `${import.meta.dir}/no-such-fixture-*.ndjson`])).rejects.toThrow('no files match');
    expect(server.calls).toEqual([]);
  } finally { source.stop(true); }
});

test('search helper returns all match pages or reports an incomplete search', async () => {
  const server = new Stub();
  const page = (id: string, next?: string) => Response.json({ resourceType: 'Bundle', type: 'searchset', entry: [{ resource: { resourceType: 'Patient', id } }], link: next ? [{ relation: 'next', url: next }] : [] });
  server.fetch = async path => path === 'Patient' ? page('a', 'next') : page('b');
  expect((await server.resources.search('Patient')).map(r => r.id)).toEqual(['a', 'b']);
  server.fetch = async () => page('a', 'next');
  await expect(server.resources.search('Patient')).rejects.toThrow('repeated next link');
  let calls = 0;
  server.fetch = async () => page('a', String(++calls));
  await expect(server.resources.search('Patient')).rejects.toThrow('100 page limit');
  expect(calls).toBe(100);
  server.fetch = async () => Response.json({ resourceType: 'OperationOutcome' });
  await expect(server.resources.search('Patient')).rejects.toThrow('not a searchset');
});

test('readiness deadline aborts a pending metadata request, even if the adapter ignores abort', async () => {
  let signal: AbortSignal | undefined;
  class Unresponsive extends FHIRServer {
    fetch(_path: RequestInfo | URL, init?: RequestInit): Promise<Response> {
      signal = init?.signal ?? undefined;
      return new Promise(() => {});
    }
  }
  await expect(new Unresponsive().ready({ timeoutMs: 20 })).rejects.toThrow('not ready after 20 ms');
  expect(signal?.aborted).toBe(true);
});

test('requests preserve an empty or non-JSON response without promising a body', async () => {
  const s = new Stub();
  s.fetch = async () => new Response('not json', { status: 502 });
  const r = await s.request<{ score: number }>('GET', 'example');
  expect(r.body).toBeNull();
  expect(r.text).toBe('not json');
  s.fetch = async () => new Response(null, { status: 204 });
  await expect(s.resources.read('Example', '1')).rejects.toThrow('expected a JSON response body');
});
