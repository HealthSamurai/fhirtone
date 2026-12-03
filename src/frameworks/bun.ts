// Framework "bun": a suite is a folder of ordinary bun:test files.
// fhirtone runs `bun test` with its preload (injects `server`) and reads the JUnit report.
import { mkdirSync, writeFileSync, existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { bunEnv, preloadPath } from "../self";
import { anchorsOf, parseJUnit, type JCase } from "../junit";
import type { Cell, Exchange, Framework, PlannedTest, Result, Suite } from "../types";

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
  const p = Bun.spawn([process.execPath, "test", "--preload", await preloadPath(), "--reporter=junit", `--reporter-outfile=${junit}`, ...extra, ...(suite.tests ?? ["."])], {
    cwd: suite.dir,
    env: { ...process.env, ...bunEnv(), FHIRTONE_CELL: cellFile },
    stdout: "pipe", stderr: "pipe",
  });
  // "::fhirtone-ex <n>" (from preload's afterEach) comes right before the "(pass|fail) name" line of that test
  const exOf = new Map<string, number>();
  let file = "", mark = 0;
  const onLine = (l: string) => {
    const f = l.match(/^(\S+\.test\.[cm]?[jt]sx?):$/);
    if (f) { file = f[1]; return; }
    const x = l.match(/^::fhirtone-ex (\d+)$/);
    if (x) { mark = Number(x[1]); return; }
    const m = l.match(LINE);
    if (!m) return;
    if (mark) { exOf.set(file + "|" + m[2], mark); mark = 0; }
    onTest?.({ status: m[1], name: m[2], ms: m[3] ? Math.round(Number(m[3]) * (m[4] === "s" ? 1000 : 1)) : undefined });
  };
  const [out, err] = await Promise.all([lines(p.stdout, onLine), lines(p.stderr, onLine)]);
  await p.exited;
  writeFileSync(join(workDir, "bun-test.log"), (out + err).replace(/^::fhirtone-ex \d+\n/gm, ""));
  if (!existsSync(junit)) throw new Error(`bun test produced no report (exit ${p.exitCode}): ${(out + err).trim().split("\n").slice(-5).join(" | ")}`);
  return { cases: parseJUnit(readFileSync(junit, "utf8"), suite.dir), log: out + err, exOf };
}

/** "cases/crud.test.ts" → "crud": the case of a suite package; undefined for other files. */
const caseOf = (file: string) => /^cases\/([a-z0-9][a-z0-9-]*)\.test\.tsx?$/.exec(file)?.[1];
/** "<case>/describe > … > title" in a suite package, "<file> > describe > … > title" otherwise. */
const idOf = (c: Pick<JCase, "file" | "path" | "title">) => {
  const k = caseOf(c.file);
  return k ? `${k}/${[...c.path, c.title].join(" > ")}` : [c.file, ...c.path, c.title].join(" > ");
};

export const bunFramework: Framework = {
  id: "bun",

  // Plan without a server: run bun test with a name filter that matches nothing — every test is
  // collected and reported as skipped, nothing is executed.
  async plan(suite, workDir) {
    const sidecar = join(workDir, "notes.json");
    const { cases } = await bunTest(suite, workDir, { plan: true, sidecar }, ["-t", NO_MATCH]);
    return cases.map((c): PlannedTest => ({ id: idOf(c), ...(caseOf(c.file) ? { case: caseOf(c.file) } : {}), file: c.file, path: c.path, title: c.title, anchors: anchorsOf(c.title), line: c.line }));
  },

  async run(cell: Cell) {
    const sidecar = join(cell.workDir, "notes.json");
    const { cases, log, exOf } = await bunTest(cell.suite, cell.workDir, {
      plan: false, sidecar,
      server: { ...cell.server, runId: cell.runId },
    }, [], cell.onTest);
    // Why a test was skipped: requires() notes, matched by title (test-level) or by describe title.
    const notes: { title: string; kind: string; reason?: string }[] = existsSync(sidecar) ? JSON.parse(readFileSync(sidecar, "utf8")) : [];
    const exFile = join(cell.workDir, "exchanges.json");
    const exchanges: Record<string, Exchange[]> = existsSync(exFile) ? JSON.parse(readFileSync(exFile, "utf8")) : {};
    const exFor = (c: JCase) => {
      const name = [...c.path, c.title].join(" > ");
      const n = exOf.get(c.file + "|" + name) ?? [...exOf].find(([k]) => k.endsWith("|" + name) && (k.startsWith(c.file + "|") || c.file.endsWith(k.split("|")[0])))?.[1];
      return n ? exchanges[n] : undefined;
    };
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
      const ex = c.status === "skip" ? undefined : exFor(c);
      return {
        suite: cell.suite.id, server: cell.server.id, test: idOf(c), anchors: anchorsOf(c.title), ms: c.ms,
        status: c.status === "skip" ? (reason ? "unsupported" : "skip") : c.status,
        reason, message: c.message?.slice(0, 4000), line: c.line,
        ...(ex?.length ? { exchanges: ex } : {}),
      };
    });
    if (!cases.length) throw new Error(`no tests reported: ${log.trim().split("\n").slice(-5).join(" | ")}`);
    return results;
  },
};
