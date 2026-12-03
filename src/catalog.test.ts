import { expect, setDefaultTimeout, test } from "bun:test";

setDefaultTimeout(30_000); // each test spawns the CLI several times
import { cpSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// A project with one local suite (cases/read.ts) and one installed npm suite package (@acme/ig-tests).
const dir = mkdtempSync(join(tmpdir(), "ft-catalog-"));
const suite = (root: string, pkg: object, cases: Record<string, string>) => {
  mkdirSync(join(root, "cases"), { recursive: true });
  writeFileSync(join(root, "package.json"), JSON.stringify(pkg));
  for (const [id, src] of Object.entries(cases)) writeFileSync(join(root, "cases", id + ".ts"), src);
};
writeFileSync(join(dir, "fhirtone.config.ts"), `export default { sources: ["."] };`);
writeFileSync(join(dir, "package.json"), JSON.stringify({ dependencies: { "@acme/ig-tests": "1.2.3" } }));
suite(join(dir, "suites/local"), { name: "local", version: "0.1.0", description: "Local checks", fhirtone: { title: "Local suite", spec: { canonical: "http://hl7.org/fhir/R4", version: "4.0.1" }, cases: ["read"] } },
  { read: `import { defineCase } from "fhirtone";
export default defineCase({ title: "Reading", tests: {
  basic: { title: "[3.1.0.2] read a patient", spec: "http.html#read", features: ["interaction:Patient.read"], test: async () => {} },
  missing: { title: "unknown id is 404", test: async () => {} },
} });` });
suite(join(dir, "node_modules/@acme/ig-tests"), { name: "@acme/ig-tests", version: "1.2.3", fhirtone: { title: "ACME IG", cases: ["profiles"] } },
  { profiles: `import { defineCase } from "fhirtone";
export default defineCase({ title: "Profiles", tests: { "us-core-patient": { title: "[us-core-1] Patient conforms", test: async () => {} } } });` });

const cli = async (...a: string[]) => {
  const p = Bun.spawn([process.execPath, join(import.meta.dir, "cli.ts"), "suites", ...a], { cwd: dir, stdout: "pipe", stderr: "pipe" });
  const [code, out, err] = await Promise.all([p.exited, new Response(p.stdout).text(), new Response(p.stderr).text()]);
  return { code, out, err };
};

test("no argument lists local and npm suites with versions and counts", async () => {
  const r = await cli();
  expect(r.code).toBe(0);
  expect(r.out).toContain("local v0.1.0  Local suite  — 1 case, 2 tests  [.]");
  expect(r.out).toContain("ig-tests v1.2.3  ACME IG  — 1 case, 1 test  [npm @acme/ig-tests@1.2.3]");
});

test("drill down: suite by id or package name → cases; suite#case → tests with rule and features", async () => {
  for (const name of ["ig-tests", "@acme/ig-tests"]) expect((await cli(name)).out).toContain("  ig-tests#profiles");
  const c = await cli("local#read");
  expect(c.code).toBe(0);
  expect(c.out).toContain("local#read/basic  [3.1.0.2] read a patient");
  expect(c.out).toContain("rule: http://hl7.org/fhir/R4/http.html#read");
  expect(c.out).toContain("features: interaction:Patient.read");
  expect(c.out).toContain("local#read/missing  unknown id is 404");
});

test("search matches ids, titles, rules and anchors; no match exits 1; unknown case exits 2; --json is data", async () => {
  expect((await cli("us-core-1")).out).toContain("ig-tests#profiles/us-core-patient");
  expect((await cli("HTTP.HTML#READ")).out).toContain("local#read/basic");
  const none = await cli("nothing-like-this");
  expect(none.code).toBe(1);
  expect(none.out).toContain('no suite, case or test matches "nothing-like-this"');
  const bad = await cli("local#nope");
  expect(bad.code).toBe(2);
  expect(bad.err).toContain('suite local has no case or test "nope" (cases: read)');
  const badTest = await cli("local#read/nope");
  expect(badTest.code).toBe(2);
  expect(badTest.err).toContain('case local#read has no test "nope"');
  const j = JSON.parse((await cli("local#read", "--json")).out);
  expect(j.kind).toBe("case");
  expect(j.case.tests.map((t: any) => t.selector)).toEqual(["local#read/basic", "local#read/missing"]);
}, 30_000);

test("a printed test selector opens that one test, for a local suite and a scoped npm package", async () => {
  const t = await cli("local#read/basic");
  expect(t.code).toBe(0);
  expect(t.out).toContain("local#read/basic  [3.1.0.2] read a patient");
  expect(t.out).toContain("rule: http://hl7.org/fhir/R4/http.html#read");
  expect(t.out).toContain("case: local#read  Reading");
  for (const sel of ["ig-tests#profiles/us-core-patient", "@acme/ig-tests#profiles/us-core-patient"]) {
    const r = await cli(sel);
    expect(r.code).toBe(0);
    expect(r.out).toContain("ig-tests#profiles/us-core-patient  [us-core-1] Patient conforms");
    expect(r.out).toContain("suite: ig-tests v1.2.3  [npm @acme/ig-tests@1.2.3]");
  }
  expect(JSON.parse((await cli("local#read/basic", "--json")).out)).toMatchObject({ kind: "test", test: { selector: "local#read/basic", features: ["interaction:Patient.read"] } });
}, 30_000);
