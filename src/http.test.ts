import { expect, test } from 'bun:test';
import { makeHttp, recordFetch } from './http';
import type { Exchange } from './types';

test('all HTTP recording paths redact response cookies without changing the response', async () => {
  const response = () => new Response('ok', { headers: { 'set-cookie': 'session=example', location: '/Patient/1' } });
  const server = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: response });
  const log: Exchange[] = [];
  try {
    const client = makeHttp(server.url.href, undefined, e => log.push(e));
    const responses = [await client.callGET('/'), await client.fetch('/'), await recordFetch(async () => response(), e => log.push(e))('/')];
    for (const r of responses) expect(r.headers.get('set-cookie')).toBe('session=example');
    expect(log).toHaveLength(3);
    for (const e of log) {
      expect(e.resHeaders?.['set-cookie']).toBe('***');
      expect(e.resHeaders?.location).toBe('/Patient/1');
    }
  } finally { server.stop(true); }
});
