import { expect, test } from 'bun:test';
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
