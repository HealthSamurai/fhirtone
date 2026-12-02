// What a suite needs, without running it (docs/design.md §16, §18):
//   fhirtone plan fhir-crud#vread                 tests with their features and fixtures
//   fhirtone caps fhir-crud                       the suite as a CapabilityStatement (kind = requirements)
//   fhirtone caps fhir-crud --against hapi        each feature: yes / no / not declared on that server
//   fhirtone caps fhir-crud --coverage <cs.json|url>   SHALL/SHOULD of a CapabilityStatement covered by which tests
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { checkFeature, parseCaps, parseFeature, type Feature } from "./caps";
import { selected } from "./frameworks/native";
import type { TestSuite } from "./suite";
import type { Capabilities, Suite } from "./types";

export interface PlannedNative { id: string; title: string; features: string[]; fixtures: { key: string; features: string[]; steps: string[] }[]; readOnly?: boolean }

export async function loadNative(suite: Suite): Promise<TestSuite> {
  if (suite.framework !== "native") throw new Error(`suite ${suite.id}: plan/caps work only for native suites (framework ${suite.framework})`);
  return (await import(join(suite.dir, "suite.ts"))).default as TestSuite;
}

/** Tests of a suite with features and fixtures (fixtures of fixtures included), filtered by suite.only. */
export async function planOf(suite: Suite): Promise<PlannedNative[]> {
  const def = await loadNative(suite);
  const fx = def.fixtures ?? {};
  const fixtureChain = (keys: string[], seen = new Set<string>()): PlannedNative["fixtures"] => keys.flatMap(k => {
    if (seen.has(k)) return [];
    seen.add(k);
    const f = fx[k];
    if (!f) return [{ key: k, features: [], steps: ["missing!"] }];
    const steps = [f.truncate?.length && "truncate", f.resources && "resources", f.setup && "setup"].filter(Boolean) as string[];
    return [...fixtureChain(f.fixtures ?? [], seen), { key: k, features: f.features ?? [], steps }];
  });
  return Object.entries(def.tests).filter(([id]) => selected(suite.only, id))
    .map(([id, t]) => ({ id, title: t.title, features: t.features ?? [], fixtures: fixtureChain(t.fixtures ?? []), readOnly: t.readOnly }));
}

/** All features a test needs: its own plus those of its fixtures. */
const allFeatures = (t: PlannedNative) => [...new Set([...t.fixtures.flatMap(f => f.features), ...t.features])];

/** The suite as a CapabilityStatement (kind = requirements), built from the features of its tests. */
export async function suiteCapabilityStatement(suite: Suite) {
  const tests = await planOf(suite);
  const rest: any = { mode: "server", interaction: [], operation: [], resource: [] };
  const res = (type: string) => {
    let r = rest.resource.find((x: any) => x.type === type);
    if (!r) rest.resource.push(r = { type, interaction: [], searchParam: [], operation: [], supportedProfile: [] });
    return r;
  };
  const instantiates: string[] = [];
  const features: { definition: string; value: string }[] = [];
  const add = (list: any[], key: string, item: any) => { if (!list.some(x => x[key] === item[key])) list.push(item); };
  const other: string[] = [];
  for (const t of tests) for (const text of allFeatures(t)) {
    if (!text.includes(":")) { other.push(text); continue; }
    const f: Feature = parseFeature(text);
    const url = /^https?:/.test(f.ref);
    switch (f.kind) {
      case "interaction": f.type ? add(res(f.type).interaction, "code", { code: f.ref }) : add(rest.interaction, "code", { code: f.ref }); break;
      case "search": add(res(f.type!).searchParam, url ? "definition" : "name", url ? { name: f.ref.split("/").pop()!, definition: f.ref } : { name: f.ref }); break;
      case "op": {
        const op = url ? { name: f.ref.split("/").pop()!, definition: f.ref } : { name: f.ref.replace(/^\$/, "") };
        f.type ? add(res(f.type).operation, "name", op) : add(rest.operation, "name", op); break;
      }
      case "profile": if (!res(f.type!).supportedProfile.includes(f.ref)) res(f.type!).supportedProfile.push(f.ref); break;
      case "caps": res(f.type!)[f.ref] = f.value === undefined ? true : f.value === "true" ? true : f.value === "false" ? false : f.value; break;
      case "instantiates": if (!instantiates.includes(f.ref)) instantiates.push(f.ref); break;
      case "feature": add(features, "definition", { definition: f.ref, value: f.value ?? "true" }); break;
    }
  }
  // drop empty arrays so the result reads like a real CapabilityStatement
  const clean = (o: any) => { for (const k of Object.keys(o)) if (Array.isArray(o[k]) && !o[k].length) delete o[k]; return o; };
  rest.resource.forEach(clean); clean(rest);
  const def = await loadNative(suite);
  return clean({
    resourceType: "CapabilityStatement",
    url: `https://fhirtone.dev/suites/${suite.id}`,
    name: suite.id.replace(/[^A-Za-z0-9]/g, "_"),
    title: def.title,
    status: "draft",
    kind: "requirements",
    date: new Date().toISOString().slice(0, 10),
    fhirVersion: "4.0.1",
    format: ["json"],
    instantiates,
    rest: [rest],
    ...(features.length ? { extension: features.map(f => ({ url: "http://hl7.org/fhir/uv/application-feature/StructureDefinition/feature",
      extension: [{ url: "definition", valueCanonical: f.definition }, { url: "value", valueString: f.value }] })) } : {}),
    ...(other.length ? { _fhirtone: { serverMethods: [...new Set(other)] } } : {}),
  });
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
export async function coverage(suite: Suite, cs: any) {
  const tests = await planOf(suite);
  const exp = (x: any) => (x?.extension ?? []).find((e: any) => /capabilitystatement-expectation$/.test(e.url))?.valueCode?.toUpperCase() ?? "";
  const reqs: { level: string; feature: string }[] = [];
  for (const rest of (cs.rest ?? []).filter((r: any) => (r.mode ?? "server") === "server")) {
    for (const i of rest.interaction ?? []) reqs.push({ level: exp(i), feature: `interaction:${i.code}` });
    for (const o of rest.operation ?? []) reqs.push({ level: exp(o), feature: `op:${o.name.replace(/^\$/, "")}` });
    for (const r of rest.resource ?? []) {
      for (const i of r.interaction ?? []) reqs.push({ level: exp(i), feature: `interaction:${r.type}.${i.code}` });
      for (const p of r.searchParam ?? []) reqs.push({ level: exp(p), feature: `search:${r.type}.${p.name}` });
      for (const o of r.operation ?? []) reqs.push({ level: exp(o), feature: `op:${r.type}.${o.name.replace(/^\$/, "")}` });
      for (const p of r.supportedProfile ?? []) reqs.push({ level: exp(r), feature: `profile:${r.type}.${p.split("|")[0]}` });
    }
  }
  // a test covers a requirement when one of its features says the same thing (search by name or by canonical tail, op with or without $)
  const norm = (f: string) => f.replace(/:\$/, ":").replace(/\.\$/, ".");
  const covers = (t: PlannedNative, req: string) => allFeatures(t).some(f => norm(f) === norm(req));
  return reqs.map(r => ({ ...r, tests: tests.filter(t => covers(t, r.feature)).map(t => `${suite.id}#${t.id}`) }));
}

export async function readJson(src: string): Promise<any> {
  if (/^https?:/.test(src)) {
    const r = await fetch(src, { headers: { accept: "application/fhir+json, application/json" } });
    if (!r.ok) throw new Error(`${src} → ${r.status}`);
    return r.json();
  }
  return JSON.parse(readFileSync(src, "utf8"));
}

export { parseCaps };
