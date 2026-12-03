import { expect, setDefaultTimeout, test } from "bun:test";

setDefaultTimeout(30_000); // each test spawns the CLI several times
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// A managed adapter that serves a tiny FHIR API in-process and records start/stop in a log file.
// FAKE_URL set = attach: start() does nothing and stop() must not close anything it did not open.
const dir = mkdtempSync(join(tmpdir(), "ft-repl-"));
mkdirSync(join(dir, "servers/fake"), { recursive: true });
writeFileSync(join(dir, "fhirtone.config.ts"), `export default { sources: ["."] };`);
writeFileSync(join(dir, "servers/fake/server.ts"), `
import { FHIRServer, resolve } from "fhirtone";
import { appendFileSync } from "node:fs";
const note = (m: string) => appendFileSync(${JSON.stringify(join(dir, "log"))}, m + "\\n");
export default class Fake extends FHIRServer {
  base = process.env.FAKE_URL ?? "";
  srv?: ReturnType<typeof Bun.serve>;
  async start(o) {
    if (this.base) { note("attach"); return; }
    if (process.env.FAKE_BROKEN) { note("start"); throw new Error("boom on start"); }
    this.srv = Bun.serve({ port: o.port, hostname: "127.0.0.1", fetch: req => {
      const p = new URL(req.url).pathname;
      if (p === "/metadata") return Response.json({ resourceType: "CapabilityStatement", fhirVersion: "4.0.1", software: { name: "fake" },
        rest: [{ resource: [{ type: "Patient", interaction: [{ code: "read" }], searchParam: [{ name: "name" }] }] }] });
      if (p === "/Patient/1") return Response.json({ resourceType: "Patient", id: "1" });
      if (p === "/Patient") return Response.json({ resourceType: "Bundle", type: "searchset", total: 1, entry: [{ resource: { resourceType: "Patient", id: "1" }, search: { mode: "match" } }] });
      return Response.json({ resourceType: "OperationOutcome", issue: [{ severity: "error", code: "not-found" }] }, { status: 404 });
    } });
    this.base = "http://127.0.0.1:" + o.port; note("start " + this.base);
  }
  async stop() { if (this.srv) { this.srv.stop(true); note("stop"); } else note("stop-noop"); }
  fetch(i, init) { return fetch(resolve(this.base, i), init); }
}`);
const log = () => existsSync(join(dir, "log")) ? readFileSync(join(dir, "log"), "utf8").trim().split("\n") : [];
const cli = async (env: Record<string, string>, ...a: string[]) => {
  writeFileSync(join(dir, "log"), "");
  const p = Bun.spawn([process.execPath, join(import.meta.dir, "cli.ts"), "repl", "--server", "fake", ...a], { cwd: dir, env: { ...process.env, ...env }, stdout: "pipe", stderr: "pipe" });
  const [code, out, err] = await Promise.all([p.exited, new Response(p.stdout).text(), new Response(p.stderr).text()]);
  return { code, out, err, log: log().filter(Boolean) };
};

test("one-shot commands answer live in text and the managed server is stopped", async () => {
  const r = await cli({}, "metadata Patient", "read Patient/1", "search Patient name=x");
  expect(r.code).toBe(0);
  expect(r.err).toContain("(not saved)");
  for (const s of ["GET /metadata → 200", "interactions: read", "GET /Patient/1 → 200", '"id": "1"', "GET /Patient?name=x → 200", "match  Patient/1"]) expect(r.out).toContain(s);
  expect(r.log[0]).toMatch(/^start /);
  expect(r.log.at(-1)).toBe("stop");
});

test("a failed command exits 1 and still stops; writes and unknown commands are refused", async () => {
  const r = await cli({}, "read Patient/2", "delete Patient/1", "get http://evil/x");
  expect(r.code).toBe(1);
  expect(r.out).toContain("GET /Patient/2 → 404");
  expect(r.out).toContain("unknown or malformed command: delete Patient/1");
  expect(r.out).toContain("unknown or malformed command: get http://evil/x");
  expect(r.log.at(-1)).toBe("stop");
});

test("interactive prompt: a failed command keeps the session going but the exit code is 1; plain EOF ends it", async () => {
  for (const input of ["read Patient/missing\nread Patient/1\nexit\n", "read Patient/missing\n"]) {
    writeFileSync(join(dir, "log"), "");
    const p = Bun.spawn([process.execPath, join(import.meta.dir, "cli.ts"), "repl", "--server", "fake"], { cwd: dir, stdin: new Blob([input]), stdout: "pipe", stderr: "pipe" });
    const [code, out] = await Promise.all([p.exited, new Response(p.stdout).text()]);
    expect(code).toBe(1);
    expect(out).toContain("GET /Patient/missing → 404");
    if (input.includes("Patient/1")) expect(out).toContain("GET /Patient/1 → 200");
    expect(log().filter(Boolean).at(-1)).toBe("stop");
  }
});

test("interactive prompt reads commands from stdin until exit", async () => {
  writeFileSync(join(dir, "log"), "");
  const p = Bun.spawn([process.execPath, join(import.meta.dir, "cli.ts"), "repl", "--server", "fake"], { cwd: dir, stdin: new Blob(["read Patient/1\nexit\n"]), stdout: "pipe", stderr: "pipe" });
  const [code, out] = await Promise.all([p.exited, new Response(p.stdout).text()]);
  expect(code).toBe(0);
  expect(out).toContain("GET /Patient/1 → 200");
  expect(log().filter(Boolean).at(-1)).toBe("stop");
});

test("a start failure still calls stop; attach leaves the server alone", async () => {
  const bad = await cli({ FAKE_BROKEN: "1" }, "metadata");
  expect(bad.code).not.toBe(0);
  expect(bad.err).toContain("boom on start");
  expect(bad.log).toEqual(["start", "stop-noop"]);
  const host = Bun.serve({ port: 0, fetch: () => Response.json({ resourceType: "CapabilityStatement", fhirVersion: "4.0.1" }) });
  try {
    const r = await cli({ FAKE_URL: `http://127.0.0.1:${host.port}` }, "metadata");
    expect(r.code).toBe(0);
    expect(r.log).toEqual(["attach", "stop-noop"]);
    expect((await fetch(`http://127.0.0.1:${host.port}/metadata`)).status).toBe(200);
  } finally { host.stop(true); }
});
