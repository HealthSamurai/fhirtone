// `fhirtone new suite|case|server`: scaffold a suite package, its case files (docs/suite-package.md) and a server
// adapter (docs/server.md).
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
    "suite.ts": suiteTemplate,
    "cases/.gitkeep": "",
  };
  for (const [f, text] of Object.entries(files)) writeFileSync(join(dir, f), text);
  return Object.keys(files).map(f => join(dir, f));
}

const suiteTemplate = `// The suite object: the SDK's REST helpers on ctx.fns — get, post, put, patch, delete and matchGet, matchPost, … —
// so every test shows its request as it goes over the wire. Add the suite's own helpers next to ...rest.
import { defineFns, rest } from "fhirtone";

export const suite = defineFns({ ...rest });
`;

const caseTemplate = (title: string) => `// Requests as they go over the wire (ctx.fns.get/post/put/delete from suite.ts), one ctx.match per answer,
// data inline, spec + the spec's own words (quote) on every test; tests in the order of the spec page's chapters.
import { suite } from "../suite";

export default suite.defineCase({
  title: ${JSON.stringify(title)},
  // spec: "http.html",            // relative to fhirtone.spec.canonical in package.json
  // quote: "…",                   // the spec's words, copied verbatim; one or several
  // fixtures: { patient: { resources: { pt: { resourceType: "Patient", active: true } } } },
  tests: {
    // ---- capabilities
    metadata: {
      title: "server returns a CapabilityStatement",
      // spec: "http.html#capabilities", quote: "…",
      readOnly: true,
      async test(ctx) {
        await ctx.fns.matchGet({ path: "metadata" }, { status: 200, body: { resourceType: "CapabilityStatement" } });
      },
    },
    // A test that writes: generated data (docs/testsuite.md#generators), cleaned up after the run.
    // "read-back": {
    //   title: "a created Patient reads back",
    //   features: ["interaction:Patient.create", "interaction:Patient.read"],
    //   async test(ctx) {
    //     const pt = ctx.ok(await ctx.fns.post({ path: "Patient", body: { resourceType: "Patient", birthDate: "2000-01-01" } }));
    //     await ctx.fns.matchGet({ path: \`Patient/\${pt.id}\` }, { status: 200, body: { birthDate: "2000-01-01" } });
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
  const suiteFile = join(o.suiteDir, "suite.ts");
  const written = [file];
  if (!existsSync(suiteFile)) { writeFileSync(suiteFile, suiteTemplate); written.push(suiteFile); }
  // Keep the explicit order complete: list existing files too if "cases" was absent.
  const listed = pkg.fhirtone.cases ?? readdirSync(casesDir).filter(f => f.endsWith(".ts") && f !== `${o.id}.ts`).map(f => f.slice(0, -3)).sort();
  pkg.fhirtone.cases = [...listed.filter(c => c !== o.id), o.id];
  const pkgFile = join(o.suiteDir, "package.json");
  writeFileSync(pkgFile, JSON.stringify(pkg, null, 2) + "\n");
  return [...written, pkgFile];
}

export interface NewServerOpts {
  /** Folder that holds server adapters: `<repo>/servers` or `<repo>/fhirtone/servers`. */
  root: string;
  id: string;
  title?: string;
}

/** Where server adapters live in the repo at `dir`: an existing fhirtone/servers, else servers/. */
export function serversRoot(dir: string): string {
  const nested = join(dir, "fhirtone");
  return existsSync(nested) ? join(nested, "servers") : join(dir, "servers");
}

/** `<ID>_URL` for a server id: "my-fhir" → "MY_FHIR_URL". */
export const urlEnv = (id: string) => `${id.toUpperCase().replace(/-/g, "_")}_URL`;

const serverTemplate = (id: string, title: string) => `import { FHIRServer, resolve, type StartOpts } from "fhirtone";

// ${title}. Attach: set ${urlEnv(id)} to the FHIR base of a running server. Reference: fhirtone docs/server.md.
export default class Server extends FHIRServer {
  title = ${JSON.stringify(title)};
  base = process.env.${urlEnv(id)} ?? "";

  async start(opts: StartOpts) {
    if (this.base) return; // attach to a running server; it is left running after the run
    throw new Error("set ${urlEnv(id)}=<FHIR base URL>, or start the server here on opts.port (managed mode)");
    // Managed with Docker Compose: extend ComposeServer instead of FHIRServer, add docker-compose.yaml next to this
    // file and call: await this.up(opts, \`http://localhost:\${opts.port}/fhir\`, { FHIRTONE_${urlEnv(id).replace(/_URL$/, "")}_PORT: String(opts.port) });
  }

  async stop() {} // managed mode: shut down what start() started

  fetch(input: RequestInfo | URL, init?: RequestInit) {
    return fetch(resolve(this.base, input), init); // add auth headers here
  }
}
`;

/** Create `<root>/<id>/server.ts` (an attachable adapter) and README.md. Returns the written paths. */
export function newServer(o: NewServerOpts): string[] {
  checkId("server", o.id);
  const dir = join(o.root, o.id);
  if (existsSync(dir)) throw new Error(`${dir} already exists`);
  const title = o.title ?? o.id;
  mkdirSync(dir, { recursive: true });
  const files = {
    "server.ts": serverTemplate(o.id, title),
    "README.md": `# ${title}\n\nAttach: \`${urlEnv(o.id)}=<FHIR base> fhirtone run smoke --server ${o.id}\`.\n` +
      `Check: \`fhirtone caps --against ${o.id}\`, \`fhirtone repl --server ${o.id} 'metadata'\`. Contract: fhirtone docs/server.md.\n`,
  };
  for (const [f, text] of Object.entries(files)) writeFileSync(join(dir, f), text);
  return Object.keys(files).map(f => join(dir, f));
}
export interface InitOpts {
  /** Project folder; created when missing. */
  dir: string;
  /** Extra sources besides "." (local suites/ and servers/). Default: the fhirtone repo with its suites and servers. */
  sources?: string[];
}

export const DEFAULT_SOURCE = "git+https://github.com/HealthSamurai/fhirtone#main";

/** Create a test project: fhirtone.config.ts (sources: "." plus the given ones), .gitignore and README.md.
 *  Refuses to overwrite an existing fhirtone.config.ts. Returns the written paths. */
export function initProject(o: InitOpts): string[] {
  const config = join(o.dir, "fhirtone.config.ts");
  if (existsSync(config)) throw new Error(`${config} already exists`);
  mkdirSync(o.dir, { recursive: true });
  const sources = [".", ...(o.sources ?? [DEFAULT_SOURCE])];
  const files: Record<string, string> = {
    "fhirtone.config.ts":
      `// Where suites and servers come from: "." = suites/ and servers/ of this folder; git URLs and paths work too.\n` +
      `export default {\n  sources: ${JSON.stringify(sources)},\n  store: ["sqlite:.fhirtone/results.db", "files"],\n};\n`,
  };
  if (!existsSync(join(o.dir, ".gitignore"))) files[".gitignore"] = ".fhirtone/\nnode_modules/\n";
  if (!existsSync(join(o.dir, "README.md"))) files["README.md"] =
    `# FHIR tests\n\n` +
    "```sh\nfhirtone suites                      # suites from the sources\n" +
    "fhirtone run fhir-r4#crud --server hapi   # suite#case; needs Docker, or set HAPI_URL for a running server\n" +
    "fhirtone ui                          # results\n" +
    "fhirtone new suite my-ig            # your own suite in suites/my-ig\n" +
    "fhirtone new server my-fhir         # your own server adapter in servers/my-fhir\n```\n";
  for (const [f, text] of Object.entries(files)) writeFileSync(join(o.dir, f), text);
  return Object.keys(files).map(f => join(o.dir, f));
}
