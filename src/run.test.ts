import { expect, test } from 'bun:test';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { run } from './run';

test('unknown servers cannot silently shrink a requested matrix or produce an empty green run', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'fhirtone-run-'));
  try {
    const opts = { sources: ['.'], baseDir: dir, outDir: join(dir, 'out'), log: () => {} };
    await expect(run({ ...opts, runId: 'empty' })).rejects.toThrow('no suites');
    mkdirSync(join(dir, 'servers', 'known'), { recursive: true });
    writeFileSync(join(dir, 'servers', 'known', 'server.ts'), 'export default {}');
    mkdirSync(join(dir, 'suites', 'smoke'), { recursive: true });
    for (const servers of [['typo'], ['known', 'typo']]) {
      const runId = servers.join('-');
      await expect(run({ ...opts, runId, servers })).rejects.toThrow('no server "typo"');
      expect(JSON.parse(readFileSync(join(opts.outDir, runId, 'run.json'), 'utf8')).status).toBe('failed');
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('a reused run id cannot overwrite existing evidence in the reports directory', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'fhirtone-evidence-'));
  try {
    const opts = { sources: [], baseDir: dir, outDir: dir, log: () => {} };
    mkdirSync(join(dir, 'saved'));
    const evidence = join(dir, 'saved', 'events.ndjson');
    writeFileSync(evidence, 'prior evidence');
    await expect(run({ ...opts, runId: 'saved' })).rejects.toThrow('already exists');
    expect(readFileSync(evidence, 'utf8')).toBe('prior evidence');
    await expect(run({ ...opts, runId: '.' })).rejects.toThrow('single directory name');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
