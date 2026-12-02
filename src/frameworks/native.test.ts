import { expect, test } from 'bun:test';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { nativeFramework } from './native';
import { FHIRServer } from '../server';

class Stub extends FHIRServer {
  async fetch(_input: RequestInfo | URL, _init?: RequestInit): Promise<Response> { return Response.json({}); }
}

async function runNative(source: string, inst = new Stub()) {
  const dir = mkdtempSync(join(tmpdir(), 'fhirtone-native-'));
  try {
    writeFileSync(join(dir, 'suite.ts'), source);
    return await nativeFramework.run({
      suite: { dir, id: 'example', framework: 'native', source: { dir, spec: '.' } },
      server: { dir, id: 'stub', baseUrl: 'http://localhost', fhirVersion: '4.0.1', caps: { interactions: {}, searchParams: {}, operations: [] } },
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
