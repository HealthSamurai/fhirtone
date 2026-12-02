import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync, statSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { $ } from 'bun';

/** Resolve NDJSON inputs before sending a bundle. A git ref is a cached snapshot, not a moving checkout. */
export async function expandFiles(files: string[], cacheDir = resolve('.fhirtone/cache/fixtures')): Promise<string[]> {
  const out: string[] = [];
  for (const spec of files) {
    if (/^https?:/.test(spec)) { out.push(spec); continue; }
    let root = process.cwd(), pattern = spec;
    const git = spec.startsWith('git+');
    if (git) {
      const m = /^git\+((?:https|file):\/\/[^#]+)#([^:]+):(.+)$/.exec(spec);
      if (!m) throw new Error('import: expected git+https://host/repo.git#ref:path (or git+file://...)');
      const [, url, ref, path] = m;
      if (ref.startsWith('-') || /[\s~^?*\[\\]/.test(ref)) throw new Error(`import: invalid git ref ${ref}`);
      if (isAbsolute(path) || path.split('/').some(s => s === '..' || s === '.git')) throw new Error('import: git path must stay in the checkout');
      root = await checkout(url, ref, cacheDir);
      pattern = path;
    }
    const matches: string[] = [];
    if (/[*?[{]/.test(pattern)) {
      for await (const path of new Bun.Glob(pattern).scan({ cwd: root, absolute: true, onlyFiles: true })) matches.push(path);
    } else {
      const path = resolve(root, pattern);
      if (existsSync(path) && statSync(path).isFile()) matches.push(path);
    }
    if (!matches.length) throw new Error(`import: no files match ${spec}`);
    for (const path of matches.sort()) {
      if (git) {
        const parts = relative(realpathSync(root), realpathSync(path)).split('/');
        if (parts[0] === '..' || parts.includes('.git')) throw new Error(`import: file outside checkout contents: ${pattern}`);
      }
      out.push(path);
    }
  }
  if (!out.length) throw new Error('import: no files match');
  return out;
}

async function checkout(url: string, ref: string, cache: string): Promise<string> {
  const key = createHash('sha256').update(JSON.stringify([url, ref])).digest('hex');
  const dest = join(cache, key);
  if (existsSync(dest)) return dest;
  mkdirSync(cache, { recursive: true });
  const temp = mkdtempSync(join(cache, '.checkout-'));
  try {
    await $`git -C ${temp} init -q`.quiet();
    // Fetch by ref rather than clone --branch: this also accepts a reachable commit hash.
    const r = await $`git -C ${temp} fetch --depth=1 --no-tags -- ${url} ${ref}`.env({ ...process.env, GIT_TERMINAL_PROMPT: '0' }).quiet().nothrow();
    if (r.exitCode) throw new Error(`import: cannot fetch git ref ${ref}: ${r.stderr.toString().trim()}`);
    await $`git -C ${temp} checkout -q --detach FETCH_HEAD`.quiet();
    try { renameSync(temp, dest); } catch (e) { if (!existsSync(dest)) throw e; } // another run filled this cache
    return dest;
  } finally { rmSync(temp, { recursive: true, force: true }); }
}
