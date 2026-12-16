import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, existsSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DEFAULT_SOURCE, initProject, newCase, newServer, newSuite, serversRoot, suitesRoot, urlEnv } from "./new";

test("new suite writes a package.json with the fhirtone key; new case adds a file and lists it", () => {
  const repo = mkdtempSync(join(tmpdir(), "ft-new-"));
  const root = suitesRoot(repo);
  newSuite({ root, id: "fhir-r4", title: "FHIR Core R4", scope: "fhirtone", spec: { canonical: "http://hl7.org/fhir/R4", version: "4.0.1" } });
  const dir = join(root, "fhir-r4");
  let pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
  expect(pkg).toMatchObject({ name: "@fhirtone/fhir-r4", version: "0.1.0", keywords: ["fhirtone-suite"],
    fhirtone: { title: "FHIR Core R4", spec: { canonical: "http://hl7.org/fhir/R4", version: "4.0.1" }, cases: [] } });
  newCase({ suiteDir: dir, id: "crud", title: "CRUD" });
  newCase({ suiteDir: dir, id: "search" });
  pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
  expect(pkg.fhirtone.cases).toEqual(["crud", "search"]);
  expect(readFileSync(join(dir, "cases/crud.ts"), "utf8")).toContain('suite.defineCase');
  expect(readFileSync(join(dir, "suite.ts"), "utf8")).toContain('defineFns({ ...rest })');
  expect(() => newCase({ suiteDir: dir, id: "crud" })).toThrow("already exists");
  expect(() => newSuite({ root, id: "fhir-r4" })).toThrow("already exists");
  expect(() => newSuite({ root, id: "Bad_Id" })).toThrow("must match");
  expect(() => newCase({ suiteDir: join(root, "nope"), id: "x" })).toThrow("not found");
});

test("the generated case loads through the fhirtone sdk", async () => {
  mkdirSync(join(import.meta.dir, "..", ".fhirtone"), { recursive: true });
  const repo = mkdtempSync(join(import.meta.dir, "..", ".fhirtone", "ft-new-tc-"));
  const dir = join(suitesRoot(repo), "s1");
  newSuite({ root: suitesRoot(repo), id: "s1" });
  newCase({ suiteDir: dir, id: "c1" });
  const mod = (await import(join(dir, "cases/c1.ts"))).default;
  expect(Object.keys(mod.tests)).toEqual(["metadata"]);
  expect(existsSync(join(dir, "README.md"))).toBe(true);
  await Bun.$`rm -rf ${repo}`;
});

test("the loader reads a generated suite and rejects typos, unlisted and missing cases", async () => {
  const { loadSuitePackage } = await import("./suite-package");
  const { writeFileSync, unlinkSync } = await import("node:fs");
  const root = suitesRoot(mkdtempSync(join(tmpdir(), "ft-load-")));
  newSuite({ root, id: "s", scope: "acme", title: "S", spec: { canonical: "http://x", version: "1" } });
  const dir = join(root, "s");
  newCase({ suiteDir: dir, id: "b" });
  newCase({ suiteDir: dir, id: "a" });
  expect(loadSuitePackage(dir, "s")).toMatchObject({ id: "s", title: "S", version: "0.1.0", cases: ["b", "a"], framework: "native" });
  expect(() => loadSuitePackage(dir, "other")).toThrow('does not match the folder');
  writeFileSync(join(dir, "cases/c.ts"), "export default {}");
  expect(() => loadSuitePackage(dir, "s")).toThrow("not listed");
  unlinkSync(join(dir, "cases/c.ts")); unlinkSync(join(dir, "cases/a.ts"));
  expect(() => loadSuitePackage(dir, "s")).toThrow('case "a" is listed');
  const pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
  pkg.fhirtone.titel = "x";
  writeFileSync(join(dir, "package.json"), JSON.stringify(pkg));
  expect(() => loadSuitePackage(dir, "s")).toThrow("unknown key fhirtone.titel");
});

test("new server writes an attachable adapter read from <ID>_URL and refuses an existing folder", async () => {
  const repo = mkdtempSync(join(tmpdir(), "ft-new-"));
  const root = serversRoot(repo);
  expect(urlEnv("my-fhir")).toBe("MY_FHIR_URL");
  const files = newServer({ root, id: "my-fhir", title: "My FHIR" });
  expect(files.map(f => f.slice(root.length + 1))).toEqual(["my-fhir/server.ts", "my-fhir/README.md"]);
  const src = readFileSync(files[0], "utf8");
  expect(src).toContain('title = "My FHIR";');
  expect(src).toContain("base = process.env.MY_FHIR_URL");
  expect(() => newServer({ root, id: "my-fhir" })).toThrow("already exists");
  expect(() => newServer({ root, id: "My_Fhir" })).toThrow("must match");
});
test("init writes a config with . plus the fhirtone repo, keeps existing files and refuses a second config", () => {
  const dir = join(mkdtempSync(join(tmpdir(), "ft-init-")), "proj");
  const files = initProject({ dir });
  expect(files.map(f => f.slice(dir.length + 1))).toEqual(["fhirtone.config.ts", ".gitignore", "README.md"]);
  expect(readFileSync(join(dir, "fhirtone.config.ts"), "utf8")).toContain(JSON.stringify([".", DEFAULT_SOURCE]));
  expect(() => initProject({ dir })).toThrow("already exists");
  const other = mkdtempSync(join(tmpdir(), "ft-init-"));
  writeFileSync(join(other, "README.md"), "mine");
  expect(initProject({ dir: other, sources: ["../ig-tests"] }).map(f => f.slice(other.length + 1))).toEqual(["fhirtone.config.ts", ".gitignore"]);
  expect(readFileSync(join(other, "fhirtone.config.ts"), "utf8")).toContain('[".","../ig-tests"]');
});
