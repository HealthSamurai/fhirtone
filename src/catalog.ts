// `fhirtone suites [query | suite | suite#case]` — the catalogue of tests you CAN run: configured sources plus
// installed npm suite packages. No server, no results store (those are `runs` / `results` / `show`).
//   no argument        every suite: id, version, title, where it comes from, cases and test counts
//   suite | package    one suite: its cases with titles and test counts
//   suite#case         one case: every test id with title, rule and features
//   anything else      search ids, titles, descriptions, rules and anchors; matches grouped by suite
// Every line that names a suite, case or test carries a selector to paste into `plan` / `run`.
import { load, specUrl } from "./frameworks/native";
import type { Suite } from "./types";

export const SUITES_HELP = `fhirtone suites [query | <suite> | <suite>#<case>] [--json]
The catalogue of available tests (configured sources + installed npm suite packages); nothing is run.
  fhirtone suites                     every suite: id, version, title, source, cases, tests
  fhirtone suites fhir-r4             one suite (id or npm package name): its cases
  fhirtone suites fhir-r4#crud        one case: test ids with title, rule link and required features
  fhirtone suites fhir-r4#crud/read   one test (any selector printed here): title, rule, features
  fhirtone suites conditional create  search suite/case/test ids and titles, descriptions, rule links, anchors
                                      A test matches when EVERY word occurs somewhere in its id, title or
                                      rule URL (any order, case-insensitive; "-", "_", "/", "#" = spaces).
                                      Rule URLs contain words like "fhir" and "r4", so generic words match
                                      broadly: search with the distinctive words, or drill down with
                                      fhirtone suites <suite>#<case>.
Each match shows a selector: paste it into fhirtone plan <selector> (fixtures, features) or
fhirtone run <selector> --server <id>. Exit 0 with matches or a full list, 1 when a search finds nothing,
2 for an unknown case or test of a known suite. Saved results are a different thing: fhirtone runs / results / show.`;

export interface CatalogTest { selector: string; id: string; title: string; rule?: string; features: string[]; anchors: string[] }
export interface CatalogCase { selector: string; id: string; title: string; tests: CatalogTest[] }
export interface CatalogSuite { selector: string; id: string; package?: string; version?: string; title?: string; description?: string; source: string; framework: string; spec?: string; cases: CatalogCase[]; tests: number }

export class CatalogNotFound extends Error {}

/** Cases and tests of one suite. A non-native (bun:test) suite has no test list before it runs. */
export async function describeSuite(s: Suite): Promise<CatalogSuite> {
  const base = { selector: s.id, id: s.id, ...(s.source.package ? { package: s.source.package } : {}), version: s.version, title: s.title, description: s.description,
    source: s.source.package ? `npm ${s.source.spec.replace(/^npm:/, "")}` : s.source.spec, framework: s.framework, spec: s.spec ? `${s.spec.canonical} (${s.spec.version})` : undefined };
  if (s.framework !== "native") return { ...base, cases: [], tests: 0 };
  const cases = (await load(s)).map(u => {
    const tests = Object.entries(u.def.tests).map(([id, t]) => ({
      selector: `${s.id}#${u.prefix}${id}`, id: u.prefix + id, title: t.title, rule: specUrl(s, t.spec, u.def.spec),
      features: t.features ?? [], anchors: [...t.title.matchAll(/\[([\w.-]+)\]/g)].map(m => m[1]).filter(a => /^\d+(\.\d+)+$|^[a-z][\w]*-[\w-]+$/.test(a)),
    }));
    return { selector: u.case ? `${s.id}#${u.case}` : s.id, id: u.case ?? "", title: u.def.title ?? u.case ?? s.id, tests };
  });
  return { ...base, cases, tests: cases.reduce((n, c) => n + c.tests.length, 0) };
}

export type CatalogView =
  | { kind: "list"; suites: CatalogSuite[] }
  | { kind: "suite"; suite: CatalogSuite }
  | { kind: "case"; suite: CatalogSuite; case: CatalogCase }
  | { kind: "test"; suite: CatalogSuite; case: CatalogCase; test: CatalogTest }
  | { kind: "search"; query: string; matches: { suite: CatalogSuite; suiteMatch: boolean; cases: CatalogCase[]; tests: CatalogTest[] }[] };

/** Decide list / drill-down / search from the argument and build the view. */
export async function catalog(all: Suite[], arg?: string): Promise<CatalogView> {
  const described = await Promise.all(all.map(describeSuite));
  if (!arg?.trim()) return { kind: "list", suites: described };
  const [name, caseId] = arg.split("#");
  const hit = described.find(s => s.id === name || s.package === name);
  if (hit && caseId === undefined) return { kind: "suite", suite: hit };
  if (hit) {
    const c = hit.cases.find(c => c.id === caseId);
    if (c) return { kind: "case", suite: hit, case: c };
    // a test selector, exactly as printed: suite#case/test (or suite#test for a suite without cases)
    for (const k of hit.cases) { const t = k.tests.find(t => t.id === caseId); if (t) return { kind: "test", suite: hit, case: k, test: t }; }
    const k = hit.cases.find(k => k.id && caseId.startsWith(k.id + "/"));
    throw new CatalogNotFound(k
      ? `case ${hit.id}#${k.id} has no test "${caseId.slice(k.id.length + 1)}" (fhirtone suites ${hit.id}#${k.id} lists its tests)`
      : `suite ${hit.id} has no case or test "${caseId}" (cases: ${hit.cases.map(c => c.id).join(", ") || "none"})`);
  }
  // words in any order, "-", "_", "/" and "#" count as spaces: "conditional create" finds "conditional-create"
  const norm = (x: string) => x.toLowerCase().replace(/[-_/#]+/g, " ");
  const words = norm(arg).split(/\s+/).filter(Boolean);
  const has = (...xs: (string | undefined)[]) => { const t = norm(xs.filter(Boolean).join(" ")); return words.every(w => t.includes(w)) || xs.some(x => x?.toLowerCase().includes(arg.toLowerCase())); };
  const matches = described.map(s => ({
    suite: s,
    suiteMatch: has(s.id, s.package, s.title, s.description),
    cases: s.cases.filter(c => c.id && has(c.id, c.title)),
    tests: s.cases.flatMap(c => c.tests).filter(t => has(t.id, t.title, t.rule, ...t.anchors)),
  })).filter(m => m.suiteMatch || m.cases.length || m.tests.length);
  return { kind: "search", query: arg, matches };
}

const n = (x: number, w: string) => `${x} ${w}${x === 1 ? "" : "s"}`;
const suiteLine = (s: CatalogSuite) =>
  `${s.selector}${s.version ? ` v${s.version}` : ""}  ${s.title ?? ""}  — ${s.framework === "native" ? `${n(s.cases.length, "case")}, ${n(s.tests, "test")}` : `${s.framework} suite, tests are listed when it runs`}  [${s.source}]`;
const testLines = (t: CatalogTest, pad = "  ") => [
  `${pad}${t.selector}  ${t.title}`,
  ...(t.rule ? [`${pad}    rule: ${t.rule}`] : []),
  ...(t.features.length ? [`${pad}    features: ${t.features.join(", ")}`] : []),
];

export function catalogText(v: CatalogView): string {
  if (v.kind === "list") return v.suites.length
    ? [...v.suites.map(suiteLine), "", "fhirtone suites <suite> lists its cases; fhirtone suites <text> searches"].join("\n")
    : "no suites in the configured sources or installed packages";
  if (v.kind === "suite") {
    const s = v.suite;
    return [suiteLine(s), ...(s.description ? [`  ${s.description}`] : []), ...(s.spec ? [`  spec: ${s.spec}`] : []), "",
      ...(s.framework !== "native" ? [`  run: fhirtone run ${s.id} --server <id>`] : s.cases.map(c => `  ${c.selector.padEnd(s.id.length + 16)} ${c.title}  (${n(c.tests.length, "test")})`)),
      ...(s.framework === "native" ? ["", `fhirtone suites ${s.cases[0]?.selector ?? s.id} lists the tests of a case; fhirtone run <selector> --server <id> runs it`] : []),
    ].join("\n");
  }
  if (v.kind === "case") return [`${v.case.selector}  ${v.case.title}  (${n(v.case.tests.length, "test")}, suite ${v.suite.id}${v.suite.version ? ` v${v.suite.version}` : ""})`, "",
    ...v.case.tests.flatMap(t => testLines(t)), "", `fhirtone plan <selector> adds fixtures; fhirtone run <selector> --server <id> runs it`].join("\n");
  if (v.kind === "test") return [...testLines(v.test, ""),
    `    case: ${v.case.selector}  ${v.case.title}`, `    suite: ${v.suite.id}${v.suite.version ? ` v${v.suite.version}` : ""}  [${v.suite.source}]`, "",
    `fhirtone plan ${v.test.selector} adds fixtures; fhirtone run ${v.test.selector} --server <id> runs it`].join("\n");
  if (!v.matches.length) return `no suite, case or test matches "${v.query}" — fhirtone suites lists everything`;
  const total = v.matches.reduce((k, m) => k + m.tests.length, 0);
  return [`"${v.query}": ${n(v.matches.length, "suite")}, ${n(total, "test")}`, ...v.matches.flatMap(m => [
    "", suiteLine(m.suite),
    ...m.cases.map(c => `  ${c.selector}  ${c.title}  (case, ${n(c.tests.length, "test")})`),
    ...m.tests.flatMap(t => testLines(t)),
  ]), "", `run one: fhirtone run ${v.matches.flatMap(m => m.tests)[0]?.selector ?? v.matches[0].suite.id} --server <id>   (plan <selector> shows its fixtures)`].join("\n");
}
