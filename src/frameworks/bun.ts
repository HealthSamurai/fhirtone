// Framework "bun": a suite is a folder of ordinary bun:test files.
// fhirtone runs `bun test` with its preload (injects `server`) and reads the JUnit report.
import { mkdirSync, writeFileSync, existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { anchorsOf, parseJUnit, type JCase } from "../junit";
import type { Cell, Framework, PlannedTest, Result, Suite } from "../types";

const PRELOAD = resolve(import.meta.dir, "../preload.ts");
const NO_MATCH = "__fhirtone_plan_only_matches_nothing__";

// bun test prints "(pass) a > b > title [12.00ms]" per test as it finishes
const LINE = /^\((pass|fail|skip|todo)\) (.+?)(?: \[([\d.]+)(m?s)\])?$/;

async function lines(stream: ReadableStream<Uint8Array>, onLine: (l: string) => void) {
  let all = "", buf = "";
  const dec = new TextDecoder();
  for await (const chunk of stream) {
    const s = dec.decode(chunk, { stream: true });
    all += s; buf += s;
    let i;
    while ((i = buf.indexOf("\n")) >= 0) { onLine(buf.slice(0, i).replace(/\x1b\[[0-9;]*m/g, "")); buf = buf.slice(i + 1); }
  }
  if (buf) onLine(buf);
  return all;
}

async function bunTest(suite: Suite, workDir: string, cellJson: object, extra: string[], onTest?: Cell["onTest"]) {
  mkdirSync(workDir, { recursive: true });
  const cellFile = join(workDir, "cell.json");
  const junit = join(workDir, "junit.xml");
  writeFileSync(cellFile, JSON.stringify(cellJson));
  const p = Bun.spawn([process.execPath, "test", "--preload", PRELOAD, "--reporter=junit", `--reporter-outfile=${junit}`, ...extra, ...(suite.tests ?? ["."])], {
    cwd: suite.dir,
    env: { ...process.env, FHIRTONE_CELL: cellFile },
    stdout: "pipe", stderr: "pipe",
  });
  const onLine = (l: string) => {
    const m = onTest && l.match(LINE);
    if (m) onTest!({ status: m[1], name: m[2], ms: m[3] ? Math.round(Number(m[3]) * (m[4] === "s" ? 1000 : 1)) : undefined });
  };
  const [out, err] = await Promise.all([lines(p.stdout, onLine), lines(p.stderr, onLine)]);
  await p.exited;
  writeFileSync(join(workDir, "bun-test.log"), out + err);
  if (!existsSync(junit)) throw new Error(`bun test produced no report (exit ${p.exitCode}): ${(out + err).trim().split("\n").slice(-5).join(" | ")}`);
  return { cases: parseJUnit(readFileSync(junit, "utf8"), suite.dir), log: out + err };
}

const idOf = (c: Pick<JCase, "file" | "path" | "title">) => [c.file, ...c.path, c.title].join(" > ");

export const bunFramework: Framework = {
  id: "bun",

  // Plan without a server: run bun test with a name filter that matches nothing — every test is
  // collected and reported as skipped, nothing is executed.
  async plan(suite, workDir) {
    const sidecar = join(workDir, "notes.json");
    const { cases } = await bunTest(suite, workDir, { plan: true, sidecar }, ["-t", NO_MATCH]);
    return cases.map((c): PlannedTest => ({ id: idOf(c), file: c.file, path: c.path, title: c.title, anchors: anchorsOf(c.title) }));
  },

  async run(cell: Cell) {
    const sidecar = join(cell.workDir, "notes.json");
    const { cases, log } = await bunTest(cell.suite, cell.workDir, {
      plan: false, sidecar,
      server: { ...cell.server, runId: cell.runId },
    }, [], cell.onTest);
    // Why a test was skipped: requires() notes, matched by title (test-level) or by describe title.
    const notes: { title: string; kind: string; reason?: string }[] = existsSync(sidecar) ? JSON.parse(readFileSync(sidecar, "utf8")) : [];
    const why = (c: JCase) => {
      const own = notes.find(n => n.kind === "test" && n.title === c.title && n.reason);
      if (own) return own.reason;
      for (let i = c.path.length - 1; i >= 0; i--) {
        const d = notes.find(n => n.kind === "describe" && n.title === c.path[i] && n.reason);
        if (d) return d.reason;
      }
    };
    const results = cases.map((c): Result => {
      const reason = c.status === "skip" ? why(c) : undefined;
      return {
        suite: cell.suite.id, server: cell.server.id, test: idOf(c), anchors: anchorsOf(c.title), ms: c.ms,
        status: c.status === "skip" ? (reason ? "unsupported" : "skip") : c.status,
        reason, message: c.message?.slice(0, 4000),
      };
    });
    if (!cases.length) throw new Error(`no tests reported: ${log.trim().split("\n").slice(-5).join(" | ")}`);
    return results;
  },
};
