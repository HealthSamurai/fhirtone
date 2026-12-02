import { expect, test } from 'bun:test';
import { FHIRServer } from './server';

class Stub extends FHIRServer {
  calls: string[] = [];
  async fetch(input: RequestInfo | URL): Promise<Response> {
    this.calls.push(String(input));
    return Response.json({});
  }
}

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
