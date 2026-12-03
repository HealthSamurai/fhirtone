// `fhirtone new suite|case`: scaffold a suite package and its case files (docs/suite-package.md).
import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { readSuitePackage, type SuiteManifest } from "./suite-package";

const ID = /^[a-z0-9][a-z0-9-]*$/;

export interface NewSuiteOpts {
  /** Folder that holds suites: `<repo>/suites` or `<repo>/fhirtone/suites`. */
  root: string;
  id: string;
  /** Short display name; default: the id. */
  title?: string;
  description?: string;
  /** npm scope without "@", e.g. "fhirtone" → name "@fhirtone/<id>". */
  scope?: string;
  spec?: { canonical: string; version: string };
}

export interface NewCaseOpts {
  /** The suite folder (holds package.json). */
  suiteDir: string;
  id: string;
  title?: string;
}

function checkId(kind: string, id: string) {
  if (!ID.test(id)) throw new Error(`${kind} id "${id}" must match ${ID} (lowercase letters, digits, "-")`);
}

/** Where suites live in the repo at `dir`: an existing fhirtone/suites, else suites/. */
export function suitesRoot(dir: string): string {
  const nested = join(dir, "fhirtone");
  return existsSync(nested) ? join(nested, "suites") : join(dir, "suites");
}

/** Create `<root>/<id>/` with package.json, cases/ and README.md. Returns the written paths. */
export function newSuite(o: NewSuiteOpts): string[] {
  checkId("suite", o.id);
  const dir = join(o.root, o.id);
  if (existsSync(dir)) throw new Error(`${dir} already exists`);
  const fhirtone: SuiteManifest = { title: o.title ?? o.id };
  if (o.spec) fhirtone.spec = o.spec;
  fhirtone.cases = [];
  const pkg = {
    name: o.scope ? `@${o.scope.replace(/^@/, "")}/${o.id}` : o.id,
    version: "0.1.0",
    description: o.description ?? "",
    keywords: ["fhirtone-suite"],
    type: "module",
    peerDependencies: { fhirtone: "*" },
    fhirtone,
  };
  mkdirSync(join(dir, "cases"), { recursive: true });
  const files = {
    "package.json": JSON.stringify(pkg, null, 2) + "\n",
    "README.md": `# ${pkg.fhirtone.title}\n\n${o.description ?? ""}${o.spec ? `\n\nSpec: ${o.spec.canonical} (${o.spec.version})` : ""}\n\n` +
      `Add a case: \`fhirtone new case ${o.id} <case-id>\`. Format: fhirtone docs/suite-package.md.\n`,
    "cases/.gitkeep": "",
  };
  for (const [f, text] of Object.entries(files)) writeFileSync(join(dir, f), text);
  return Object.keys(files).map(f => join(dir, f));
}

const caseTemplate = (title: string) => `import { defineCase } from "fhirtone";

export default defineCase({
  title: ${JSON.stringify(title)},
  // spec: "http.html",            // relative to fhirtone.spec.canonical in package.json
  // fixtures: { patient: { resources: { pt: { resourceType: "Patient", active: true } } } },
  tests: {
    metadata: {
      title: "server returns a CapabilityStatement",
      readOnly: true,
      async test(ctx) {
        ctx.match(await ctx.server.fetch("metadata"), { status: 200, body: { resourceType: "CapabilityStatement" } });
      },
    },
    // A test that writes: generated data (docs/testsuite.md#generators), cleaned up after the run.
    // "read-back": {
    //   title: "a created Patient reads back",
    //   features: ["interaction:Patient.create", "interaction:Patient.read"],
    //   async test(ctx) {
    //     const pt = await ctx.server.resources.create(ctx.gen.patient({ birthDate: "2000-01-01" }));
    //     ctx.match(await ctx.server.read("Patient", pt.id!), { status: 200, body: { birthDate: "2000-01-01" } });
    //   },
    // },
  },
});
`;

/** Create `cases/<id>.ts` with one sample test and append the id to fhirtone.cases. Returns the written paths. */
export function newCase(o: NewCaseOpts): string[] {
  checkId("case", o.id);
  const pkg = readSuitePackage(o.suiteDir);
  const casesDir = join(o.suiteDir, "cases");
  const file = join(casesDir, `${o.id}.ts`);
  if (existsSync(file)) throw new Error(`${file} already exists`);
  mkdirSync(casesDir, { recursive: true });
  writeFileSync(file, caseTemplate(o.title ?? o.id));
  // Keep the explicit order complete: list existing files too if "cases" was absent.
  const listed = pkg.fhirtone.cases ?? readdirSync(casesDir).filter(f => f.endsWith(".ts") && f !== `${o.id}.ts`).map(f => f.slice(0, -3)).sort();
  pkg.fhirtone.cases = [...listed.filter(c => c !== o.id), o.id];
  const pkgFile = join(o.suiteDir, "package.json");
  writeFileSync(pkgFile, JSON.stringify(pkg, null, 2) + "\n");
  return [file, pkgFile];
}
