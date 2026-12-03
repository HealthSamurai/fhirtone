import { expect, setDefaultTimeout, test } from "bun:test";

setDefaultTimeout(30_000); // each test spawns the CLI several times
import { mkdtempSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// A file store with two runs: an older finished one and a newer one still running.
const dir = mkdtempSync(join(tmpdir(), "ft-inspect-"));
const reports = join(dir, ".fhirtone/reports");
const run = (id: string, startedAt: string, status: string, results: object[]) => {
  mkdirSync(join(reports, id), { recursive: true });
  writeFileSync(join(reports, id, "run.json"), JSON.stringify({ runId: id, status, startedAt, fhirtone: "t",
    suites: [{ id: "s", version: "1.2.0", framework: "native", tests: 2, source: {} }],
    servers: [{ id: "a", source: {}, software: { name: "SrvA", version: "9" } }, { id: "b", source: {} }] }));
  writeFileSync(join(reports, id, "plan.json"), JSON.stringify({ s: [{ id: "read", title: "[1.2] read works" }] }));
  writeFileSync(join(reports, id, "results.ndjson"), results.map(r => JSON.stringify(r)).join("\n") + "\n");
};
run("r1", "2026-01-01T00:00:00Z", "done", [
  { suite: "s", server: "a", test: "read", status: "fail", anchors: ["1.2"], ms: 3, spec: "http://x/read", message: "match: 1 mismatch\n  status: expected 200, got 500\n    at foo (x.ts:1)",
    exchanges: [{ method: "POST", url: "http://h/fhir/Patient", status: 201, ms: 1, note: "fixture p", reqBody: "{\"a\":1}", resBody: "{\"id\":\"1\"}" },
                { method: "GET", url: "http://h/fhir/Patient/1", status: 500, ms: 1, resBody: "boom" }] },
  { suite: "s", server: "b", test: "read", status: "unsupported", anchors: ["1.2"], ms: 0, reason: "CapabilityStatement: no read on Patient", exchanges: [] },
]);
run("r2", "2026-01-02T00:00:00Z", "running", []);

const cli = async (...a: string[]) => {
  const p = Bun.spawn([process.execPath, join(import.meta.dir, "cli.ts"), ...a], { cwd: dir, stdout: "pipe", stderr: "pipe" });
  const [code, out, err] = await Promise.all([p.exited, new Response(p.stdout).text(), new Response(p.stderr).text()]);
  return { code, out, err };
};

test("runs lists runs newest first; latest skips a running one and names the real id", async () => {
  const r = await cli("runs");
  expect(r.code).toBe(0);
  expect(r.out.indexOf("r2")).toBeLessThan(r.out.indexOf("r1"));
  const l = await cli("results");
  expect(l.out).toContain("run r1");
  expect(l.out).toContain("fail        a          s#read  — match: 1 mismatch · status: expected 200, got 500");
});

test("results filters by server and status; an empty selection is not an error, an unknown run is", async () => {
  expect((await cli("results", "r1", "--server", "b")).out).toContain("unsupported b          s#read  — CapabilityStatement: no read on Patient");
  const empty = await cli("results", "r1", "--status", "error");
  expect(empty.code).toBe(0);
  expect(empty.out).toContain("0 results");
  for (const bad of [["results", "nope"], ["results", "r1", "--server", "zz"], ["results", "r1", "--status", "bad"]]) {
    const r = await cli(...bad);
    expect(r.code).toBe(2);
    expect(r.err).toMatch(/^fhirtone: /);
  }
});

test("show prints status, why, rule, versions and HTTP; bodies only on request; --json is stable", async () => {
  const s = await cli("show", "s#read", "--server", "a", "--run", "r1");
  expect(s.code).toBe(0);
  for (const line of ["status:  fail", "rule:    http://x/read", "suite:   s v1.2.0", "server:  a (SrvA 9)", "run:     r1",
                      "POST /fhir/Patient → 201  (fixture p)", "GET /fhir/Patient/1 → 500"]) expect(s.out).toContain(line);
  expect(s.out).not.toContain("at foo");
  expect(s.out).not.toContain("boom");
  expect((await cli("show", "s#read", "--server", "a", "--run", "r1", "--body")).out).toContain("boom");
  const u = JSON.parse((await cli("show", "s#read", "--server", "b", "--run", "r1", "--json")).out);
  expect(u).toMatchObject({ run: "r1", status: "unsupported", reason: "CapabilityStatement: no read on Patient", exchanges: [] });
  const j = JSON.parse((await cli("show", "s#read", "--server", "a", "--run", "r1", "--json")).out);
  expect(Object.keys(j.exchanges[0]).sort()).toEqual(["method", "ms", "note", "status", "url"]);
  expect((await cli("show", "s#nope", "--server", "a", "--run", "r1")).code).toBe(2);
});

test("show --previous compares with the newest earlier finished run that has the same test and server", async () => {
  run("r0", "2025-12-31T00:00:00Z", "done", [
    { suite: "s", server: "a", test: "read", status: "pass", anchors: [], ms: 1, exchanges: [{ method: "POST", url: "http://h/fhir/Patient", status: 201, ms: 1, note: "fixture p" }, { method: "GET", url: "http://h/fhir/Patient/0", status: 200, ms: 1 }] },
  ]);
  const r = await cli("show", "s#read", "--server", "a", "--run", "r1", "--previous");
  expect(r.code).toBe(0);
  expect(r.out).toContain("previous: run r0");
  expect(r.out).toContain("status   pass  →  fail");
  expect(r.out).toContain("why      —  →  match: 1 mismatch · status: expected 200, got 500");
  expect(r.out).toContain("before  GET /fhir/Patient/0 → 200");
  expect(r.out).toContain("now     GET /fhir/Patient/1 → 500");
  expect((await cli("show", "s#read", "--server", "a", "--run", "r0", "--previous")).out).toContain("previous: no earlier finished run has s#read on a");
  expect(JSON.parse((await cli("show", "s#read", "--server", "a", "--run", "r1", "--previous", "--json")).out).previous).toMatchObject({ run: "r0", status: "pass" });
}, 30_000);

test("--previous: same method/path/status with different bodies is reported as same requests, labelled as not comparing bodies", async () => {
  const ex = (body: string) => [{ method: "GET", url: "http://h/fhir/Patient/aaaaaaaa-1111", status: 200, ms: 1, resBody: body }];
  run("p1", "2026-02-01T00:00:00Z", "done", [{ suite: "s", server: "a", test: "read", status: "pass", anchors: [], ms: 1, exchanges: ex('{"name":"Old"}') }]);
  run("p2", "2026-02-02T00:00:00Z", "done", [{ suite: "s", server: "a", test: "read", status: "pass", anchors: [], ms: 1, exchanges: ex('{"name":"New"}') }]);
  const r = await cli("show", "s#read", "--server", "a", "--run", "p2", "--previous");
  expect(r.out).toContain("previous: run p1");
  expect(r.out).toContain("http     same 1 request (method, path, status only; ids masked; bodies and headers not compared)");
  expect(r.out).not.toContain("Old");
  expect(r.out).not.toContain("New");
});