// How fhirtone runs itself: from sources (`bun src/cli.ts`) or as one compiled binary (`bun run build`).
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

/** True inside a `bun build --compile` binary: sources live in Bun's virtual file system. */
export const COMPILED = import.meta.dir.startsWith("/$bunfs") || /[\\/]~BUN[\\/]/.test(import.meta.dir);

/** argv prefix that starts the fhirtone CLI. */
export const cliCommand = (): string[] => COMPILED ? [process.execPath] : [process.execPath, resolve(import.meta.dir, "cli.ts")];

/** Extra env for a child that must act as plain `bun` (e.g. `bun test`): the binary is bun itself. */
export const bunEnv = (): Record<string, string> => COMPILED ? { BUN_BE_BUN: "1" } : {};

/** Path of the bun:test preload. The binary embeds a prebuilt bundle (dist/fhirtone-preload.js, see
 *  `bun run build`) and writes it to a temp file once per content hash. */
export async function preloadPath(): Promise<string> {
  if (!COMPILED) return resolve(import.meta.dir, "preload.ts");
  const text: string = (await import("../dist/fhirtone-preload.txt" as string, { with: { type: "text" } }) as { default: string }).default;
  const out = join(tmpdir(), `fhirtone-preload-${Bun.hash(text).toString(16)}.js`);
  if (!existsSync(out)) { mkdirSync(tmpdir(), { recursive: true }); writeFileSync(out, text); }
  return out;
}
