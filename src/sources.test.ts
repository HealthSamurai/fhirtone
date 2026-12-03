import { expect, test } from 'bun:test';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { discover, findSuite, noSuiteError, npmSuiteSources, resolveSource } from './sources';

const suitePkg = (dir: string, name: string) => {
  mkdirSync(join(dir, 'cases'), { recursive: true });
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name, version: '1.2.3', fhirtone: { cases: ['hello'] } }));
  writeFileSync(join(dir, 'cases', 'hello.ts'), 'export default { title: "Hello", tests: { ok: { title: "ok", test() {} } } };');
};
const env = () => ({ dir: '', runId: 't', log: () => {}, http: () => { throw new Error('no http'); } });

test('installed npm suite packages (scoped direct dependencies) are suites, found by id or package name; nothing is fetched', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'fhirtone-npm-'));
  try {
    writeFileSync(join(dir, 'package.json'), JSON.stringify({
      dependencies: { '@acme/my-ig': '1.2.3', 'left-pad': '1', fhirtone: '*' }, devDependencies: { '@acme/not-installed': '1' },
    }));
    suitePkg(join(dir, 'node_modules', '@acme', 'my-ig'), '@acme/my-ig');
    mkdirSync(join(dir, 'node_modules', 'left-pad'), { recursive: true });
    writeFileSync(join(dir, 'node_modules', 'left-pad', 'package.json'), JSON.stringify({ name: 'left-pad', version: '1.0.0' }));
    suitePkg(join(dir, 'node_modules', '@acme', 'transitive'), '@acme/transitive');  // installed, but not a direct dependency

    const npm = npmSuiteSources(dir);
    expect(npm.sources.map(s => s.spec)).toEqual(['npm:@acme/my-ig@1.2.3']);
    expect(npm.missing).toEqual(['@acme/not-installed']);

    const { suites } = await discover(npm.sources, env);
    expect(suites.map(s => [s.id, s.version, s.cases])).toEqual([['my-ig', '1.2.3', ['hello']]]);
    expect(findSuite(suites, 'my-ig')?.id).toBe('my-ig');
    expect(findSuite(suites, '@acme/my-ig')?.id).toBe('my-ig');
    expect(findSuite(suites, '@other/my-ig')).toBeUndefined();
    expect(noSuiteError('typo', suites, npm.missing).message).toBe(
      'no suite "typo" in the sources or installed packages (available: my-ig (@acme/my-ig); declared in package.json but not installed: @acme/not-installed — run npm install)');

    // a local suite with the same id is an explicit conflict that names both places
    suitePkg(join(dir, 'suites', 'my-ig'), '@local/my-ig');
    const local = await resolveSource('.', dir, join(dir, 'cache'));
    await expect(discover([local, ...npm.sources], env)).rejects.toThrow(/suite "my-ig" is defined twice: in source \. \(.*suites\/my-ig\) and in npm package @acme\/my-ig .*remove one/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('no package.json: no npm suites', () => {
  const dir = mkdtempSync(join(tmpdir(), 'fhirtone-npm-'));
  try { expect(npmSuiteSources(dir)).toEqual({ sources: [], missing: [] }); } finally { rmSync(dir, { recursive: true, force: true }); }
});
