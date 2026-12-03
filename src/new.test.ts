import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { newCase, newSuite, suitesRoot } from "./new";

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
  expect(readFileSync(join(dir, "cases/crud.ts"), "utf8")).toContain('defineCase');
  expect(() => newCase({ suiteDir: dir, id: "crud" })).toThrow("already exists");
  expect(() => newSuite({ root, id: "fhir-r4" })).toThrow("already exists");
  expect(() => newSuite({ root, id: "Bad_Id" })).toThrow("must match");
  expect(() => newCase({ suiteDir: join(root, "nope"), id: "x" })).toThrow("not found");
});

test("the generated case loads through the fhirtone sdk", async () => {
  const repo = mkdtempSync(join(import.meta.dir, "..", ".fhirtone", "ft-new-tc-"));
  const dir = join(suitesRoot(repo), "s1");
  newSuite({ root: suitesRoot(repo), id: "s1" });
  newCase({ suiteDir: dir, id: "c1" });
  const mod = (await import(join(dir, "cases/c1.ts"))).default;
  expect(Object.keys(mod.tests)).toEqual(["metadata"]);
  expect(existsSync(join(dir, "README.md"))).toBe(true);
  await Bun.$`rm -rf ${repo}`;
});
