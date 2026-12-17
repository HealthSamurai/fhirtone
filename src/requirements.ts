// What a suite needs, without running it (docs/design.md §16, §18):
//   fhirtone plan fhir-r4#crud/vread               tests with their features and fixtures
//   fhirtone caps fhir-r4                        the suite as a CapabilityStatement (kind = requirements)
//   fhirtone caps fhir-r4 --against hapi      each feature: yes / no / not declared on that server
//   fhirtone caps fhir-r4 --coverage <cs.json|url>   SHALL/SHOULD of a CapabilityStatement covered by which tests
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { alternatives, checkFeature, parseCaps, parseFeature, type Feature } from "./caps";
import { load, selected, specUrl } from "./frameworks/native";
import { quotesOf, type TestSuite } from "./suite";
import type { Capabilities, Resource, Suite } from "./types";
import { objects, strings, string, serverRests, type JsonObject } from "./caps-json";

export interface PlannedNative { id: string; title: string; features: string[]; fixtures: { key: string; features: string[]; steps: string[] }[]; readOnly?: boolean; spec?: string; level?: string; quote?: { text: string; spec?: string }[] }

/** The case files of a native suite (one unit for a legacy suite.ts). */
export async function loadNative(suite: Suite) {
  if (suite.framework !== "native") throw new Error(`suite ${suite.id}: plan/caps work only for native suites (framework ${suite.framework})`);
  return load(suite);
}

/** Tests of a suite with features and fixtures (fixtures of fixtures included), filtered by suite.only. */
export async function planOf(suite: Suite): Promise<PlannedNative[]> {
  return (await loadNative(suite)).flatMap(u => planUnit(suite, u.prefix, u.def));
}

function planUnit(suite: Suite, prefix: string, def: TestSuite): PlannedNative[] {
  const fx = def.fixtures ?? {};
  const fixtureChain = (keys: string[], seen = new Set<string>()): PlannedNative["fixtures"] => keys.flatMap(k => {
    if (seen.has(k)) return [];
    seen.add(k);
    const f = fx[k];
    if (!f) return [{ key: k, features: [], steps: ["missing!"] }];
    const steps = [f.truncate?.length && "truncate", f.resources && "resources", f.setup && "setup"].filter(Boolean) as string[];
    return [...fixtureChain(f.fixtures ?? [], seen), { key: k, features: f.features ?? [], steps }];
  });
  return Object.entries(def.tests).filter(([id]) => selected(suite.only, prefix + id))
    .map(([id, t]) => ({ id: prefix + id, title: t.title, features: t.features ?? [], fixtures: fixtureChain(t.fixtures ?? []), readOnly: t.readOnly, spec: specUrl(suite, t.spec, def.spec), ...(t.level ? { level: t.level } : {}), ...(t.quote ? { quote: quotesOf(t.quote).map(q => ({ text: q.text, ...(q.spec ? { spec: specUrl(suite, q.spec) } : {}), ...(q.author ? { author: q.author } : {}) })) } : {}) }));
}

/** All features a test needs: its own plus those of its fixtures; "a or b" counts as both a and b. */
const allFeatures = (t: PlannedNative) => [...new Set([...t.fixtures.flatMap(f => f.features), ...t.features].flatMap(alternatives))];

/** The suite as a CapabilityStatement (kind = requirements), built from the features of its tests. */
export async function suiteCapabilityStatement(suite: Suite): Promise<Resource> {
  const tests = await planOf(suite);
  type Fields = Record<string, string>;
  type ResourceDecl = JsonObject & { type: string; interaction: Fields[]; operation: Fields[]; searchParam: Fields[]; supportedProfile: string[] };
  const rest: { mode: string; interaction: Fields[]; operation: Fields[]; resource: ResourceDecl[] } = { mode: "server", interaction: [], operation: [], resource: [] };
  const res = (type: string) => {
    let r = rest.resource.find(x => x.type === type);
    if (!r) rest.resource.push(r = { type, interaction: [], searchParam: [], operation: [], supportedProfile: [] });
    return r;
  };
  const instantiates: string[] = [];
  const features: { definition: string; value: string }[] = [];
  const add = <T>(list: T[], key: keyof T, item: NoInfer<T>) => { if (!list.some(x => x[key] === item[key])) list.push(item); };
  const other: string[] = [];
  for (const t of tests) for (const text of allFeatures(t)) {
    if (!text.includes(":")) { other.push(text); continue; }
    const f: Feature = parseFeature(text);
    const url = /^https?:/.test(f.ref);
    switch (f.kind) {
      case "interaction": f.type ? add(res(f.type).interaction, "code", { code: f.ref }) : add(rest.interaction, "code", { code: f.ref }); break;
      case "search": add(res(f.type!).searchParam, url ? "definition" : "name", url ? { name: f.ref.split("/").pop()!, definition: f.ref } : { name: f.ref }); break;
      case "op": {
        const op: Fields = url ? { name: f.ref.split("/").pop()!, definition: f.ref } : { name: f.ref.replace(/^\$/, "") };
        f.type ? add(res(f.type).operation, "name", op) : add(rest.operation, "name", op); break;
      }
      case "profile": if (!res(f.type!).supportedProfile.includes(f.ref)) res(f.type!).supportedProfile.push(f.ref); break;
      case "caps": res(f.type!)[f.ref] = f.value === undefined ? true : f.value === "true" ? true : f.value === "false" ? false : f.value; break;
      case "instantiates": if (!instantiates.includes(f.ref)) instantiates.push(f.ref); break;
      case "feature": add(features, "definition", { definition: f.ref, value: f.value ?? "true" }); break;
    }
  }
  // drop empty arrays so the result reads like a real CapabilityStatement
  const clean = (o: JsonObject) => Object.fromEntries(Object.entries(o).filter(([, v]) => !Array.isArray(v) || v.length));
  return {
    resourceType: "CapabilityStatement",
    url: `https://fhirtone.dev/suites/${suite.id}`,
    name: suite.id.replace(/[^A-Za-z0-9]/g, "_"),
    title: suite.title ?? (await loadNative(suite))[0]?.def.title,
    status: "draft",
    kind: "requirements",
    date: new Date().toISOString().slice(0, 10),
    fhirVersion: "4.0.1",
    format: ["json"],
    ...(instantiates.length ? { instantiates } : {}),
    rest: [clean({ ...rest, resource: rest.resource.map(clean) })],
    ...(features.length ? { extension: features.map(f => ({ url: "http://hl7.org/fhir/uv/application-feature/StructureDefinition/feature",
      extension: [{ url: "definition", valueCanonical: f.definition }, { url: "value", valueString: f.value }] })) } : {}),
    ...(other.length ? { _fhirtone: { serverMethods: [...new Set(other)] } } : {}),
  };
}

/** Every feature of the suite against one server's CapabilityStatement: yes / no / not declared / bad feature. */
export async function against(suite: Suite, caps: Capabilities) {
  const tests = await planOf(suite);
  const rows = new Map<string, { feature: string; answer: string; reason?: string; tests: string[] }>();
  for (const t of tests) for (const f of allFeatures(t)) {
    if (!f.includes(":")) continue;
    let row = rows.get(f);
    if (!row) {
      try { const a = checkFeature(f, caps); row = { feature: f, answer: a.answer === "undeclared" ? "not declared" : a.answer, reason: "reason" in a ? a.reason : undefined, tests: [] }; }
      catch (e) { row = { feature: f, answer: "error", reason: (e as Error).message, tests: [] }; }
      rows.set(f, row);
    }
    row.tests.push(t.id);
  }
  return [...rows.values()];
}

/** Requirements of a CapabilityStatement (SHALL/SHOULD/MAY by the capabilitystatement-expectation extension)
 *  and which tests of the suite cover each. */
export async function coverage(suite: Suite, cs: unknown) {
  const tests = await planOf(suite);
  const exp = (x: JsonObject) => {
    const ext = objects(x.extension).find(e => typeof e.url === "string" && e.url.endsWith("capabilitystatement-expectation"));
    return string(ext?.valueCode)?.toUpperCase() ?? "";
  };
  const reqs: { level: string; feature: string }[] = [];
  for (const rest of serverRests(cs)) {
    for (const i of objects(rest.interaction)) if (typeof i.code === "string") reqs.push({ level: exp(i), feature: `interaction:${i.code}` });
    for (const o of objects(rest.operation)) if (typeof o.name === "string") reqs.push({ level: exp(o), feature: `op:${o.name.replace(/^\$/, "")}` });
    for (const r of objects(rest.resource)) {
      if (typeof r.type !== "string") continue;
      for (const i of objects(r.interaction)) if (typeof i.code === "string") reqs.push({ level: exp(i), feature: `interaction:${r.type}.${i.code}` });
      for (const p of objects(r.searchParam)) if (typeof p.name === "string") reqs.push({ level: exp(p), feature: `search:${r.type}.${p.name}` });
      for (const o of objects(r.operation)) if (typeof o.name === "string") reqs.push({ level: exp(o), feature: `op:${r.type}.${o.name.replace(/^\$/, "")}` });
      for (const p of strings(r.supportedProfile)) reqs.push({ level: exp(r), feature: `profile:${r.type}.${p.split("|")[0]}` });
    }
  }
  // a test covers a requirement when one of its features says the same thing (search by name or by canonical tail, op with or without $)
  const norm = (f: string) => f.replace(/:\$/, ":").replace(/\.\$/, ".");
  const covers = (t: PlannedNative, req: string) => allFeatures(t).some(f => norm(f) === norm(req));
  return reqs.map(r => ({ ...r, tests: tests.filter(t => covers(t, r.feature)).map(t => `${suite.id}#${t.id}`) }));
}

export async function readJson(src: string): Promise<unknown> {
  if (/^https?:/.test(src)) {
    const r = await fetch(src, { headers: { accept: "application/fhir+json, application/json" } });
    if (!r.ok) throw new Error(`${src} → ${r.status}`);
    return r.json();
  }
  return JSON.parse(readFileSync(src, "utf8"));
}

export { parseCaps };
