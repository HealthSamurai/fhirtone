import { test, expect } from 'bun:test';
import { $ } from 'bun';
import { existsSync, mkdtempSync, mkdirSync, rmSync, writeFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { expandFiles } from './import-files';

test('git fixtures: shallow ref snapshots, local glob order, cache reuse and diagnostics', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'fhirtone-import-'));
  try {
    const src = join(dir, 'repo'), bare = join(dir, 'remote.git'), cache = join(dir, 'cache');
    mkdirSync(src);
    await $`git -C ${src} init -qb main`;
    writeFileSync(join(src, 'b.ndjson'), 'first');
    await $`git -C ${src} add .`;
    const commit = () => $`git -C ${src} -c user.email=test@example.org -c user.name=test commit -qm data`;
    await commit();
    const sha = (await $`git -C ${src} rev-parse HEAD`.text()).trim();
    writeFileSync(join(src, 'a.ndjson'), 'second');
    await $`git -C ${src} add .`; await commit();
    // Local clone only; nothing is pushed or fetched over the network.
    await $`git clone -q --bare ${src} ${bare}`;
    const spec = (ref: string, path: string) => `git+${pathToFileURL(bare)}#${ref}:${path}`;
    const [a,b] = await expandFiles([spec('main', '*.ndjson')], cache);
    expect(await Bun.file(a).text()).toBe('second');
    expect(await Bun.file(b).text()).toBe('first');
    expect(existsSync(join(a, '..', '.git', 'shallow'))).toBe(true);
    expect(await expandFiles([spec(sha, '*.ndjson')], cache)).toHaveLength(1);
    await expect(expandFiles([spec('bad-ref', '*')], cache)).rejects.toThrow('cannot fetch git ref bad-ref');
    await expect(expandFiles([spec('main', 'missing.*')], cache)).rejects.toThrow('no files match');
    await expect(expandFiles([spec('main', '../*')], cache)).rejects.toThrow('stay in the checkout');
    rmSync(bare, { recursive: true });
    expect(await expandFiles([spec('main', '*.ndjson')], cache)).toEqual([a,b]);
    expect(readdirSync(cache)).toHaveLength(2);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
