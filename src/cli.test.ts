import { expect, test } from 'bun:test';
import { mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('an incomplete --server option is an error and never expands to all servers', async () => {
  for (const tail of [[], ['--out', 'unused']]) {
    // Use plan: even a parser regression cannot launch real servers in this test.
    const child = Bun.spawn([process.execPath, join(import.meta.dir, 'cli.ts'), 'plan', 'smoke', '--server', ...tail], { stdout: 'pipe', stderr: 'pipe' });
    const [exit, error] = await Promise.all([child.exited, new Response(child.stderr).text()]);
    expect(exit).not.toBe(0);
    expect(error).toContain('--server requires a value');
  }
});

test('ls without a registry lists the suites and servers of the configured sources', async () => {
  const child = Bun.spawn([process.execPath, join(import.meta.dir, 'cli.ts'), 'ls'], { cwd: join(import.meta.dir, '..'), stdout: 'pipe', stderr: 'pipe' });
  const [exit, out] = await Promise.all([child.exited, new Response(child.stdout).text()]);
  expect(exit).toBe(0);
  expect(out).toMatch(/suites:\n[\s\S]*fhir-r4[\s\S]*servers:\n[\s\S]*hapi/);
});

test('init --help prints the usage and creates nothing', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ft-init-help-'));
  const c = Bun.spawn([process.execPath, join(import.meta.dir, 'cli.ts'), 'init', '--help'], { cwd: dir, stdout: 'pipe', stderr: 'pipe' });
  const [exit, out] = await Promise.all([c.exited, new Response(c.stdout).text()]);
  expect(exit).toBe(0);
  expect(out).toStartWith('fhirtone init [dir]');
  expect(readdirSync(dir)).toEqual([]);
});

test('init with an unknown option is an error and creates nothing', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ft-init-opt-'));
  const c = Bun.spawn([process.execPath, join(import.meta.dir, 'cli.ts'), 'init', '--force'], { cwd: dir, stdout: 'pipe', stderr: 'pipe' });
  const [exit, error] = await Promise.all([c.exited, new Response(c.stderr).text()]);
  expect(exit).toBe(1);
  expect(error).toStartWith('unknown option --force');
  expect(readdirSync(dir)).toEqual([]);
});

test('docs lists the topics, prints one and rejects an unknown one', async () => {
  const cli = (...a: string[]) => {
    const c = Bun.spawn([process.execPath, join(import.meta.dir, 'cli.ts'), 'docs', ...a], { stdout: 'pipe', stderr: 'pipe' });
    return Promise.all([c.exited, new Response(c.stdout).text()]);
  };
  const [e1, index] = await cli();
  expect(e1).toBe(0);
  expect(index).toContain('testsuite');
  const [e2, match] = await cli('match');
  expect(e2).toBe(0);
  expect(match).toStartWith('# Matching responses');
  expect((await cli('nope'))[0]).toBe(2);
});
