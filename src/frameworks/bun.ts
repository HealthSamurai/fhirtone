// Framework "bun": a suite is a folder of ordinary bun:test files.
// fhirtone runs `bun test` with its preload (injects `server`) and reads the JUnit report.
import { mkdirSync, writeFileSync, existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { anchorsOf, parseJUnit, type JCase } from "../junit";
import type { Cell, Framework, PlannedTest, Result, Suite } from "../types";

const PRELOAD = resolve(import.meta.dir, "../preload.ts");
const NO_MATCH = "__fhirtone_plan_only_matches_nothing__";

async function bunTest(suite: Suite, workDir: string, cellJson: object, extra: string[]) {
  mkdirSync(workDir, { recursive: true });
  const cellFile = join(workDir, "cell.json");
  const junit = join(workDir, "junit.xml");
  writeFileSync(cellFile, JSON.stringify(cellJson));
  const p = Bun.spawn([process.execPath, "test", "--preload", PRELOAD, "--reporter=junit", `--reporter-outfile=${junit}`, ...extra, ...(suite.tests ?? ["."])], {
    cwd: suite.dir,
    env: { ...process.env, FHIRTONE_CELL: cellFile },
    stdout: "pipe", stderr: "pipe",
  });
  const [out, err] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text()]);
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
    }, []);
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
