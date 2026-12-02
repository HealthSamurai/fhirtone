// CapabilityStatement → Capabilities, and the `features` check (docs/design.md §15).
//
//   kind:[Type.]ref[=value]
//   interaction:Patient.create   interaction:transaction
//   search:Patient.family        search:Patient.http://…/SearchParameter/us-core-race
//   op:Patient.$validate         op:$export   op:http://…/OperationDefinition/export
//   profile:Patient.http://…/StructureDefinition/us-core-patient
//   caps:Patient.conditionalCreate   caps:Patient.versioning=versioned-update
//   instantiates:http://…/CapabilityStatement/us-core-server
//   feature:http://…/FeatureDefinition/x=true
//
// Three answers: "yes" (declared) → run; "no" (absent or declared off) → unsupported;
// "undeclared" (an optional flag the server simply does not state) → run, with a note.
// A typo (unknown kind, interaction code or flag) throws FeatureError → the test is an error, not unsupported.
import type { Capabilities, Http } from "./types";

export async function readCaps(http: Http): Promise<Capabilities> {
  const r = await http.callGET("/metadata");
  if (r.status !== 200) throw new Error(`GET /metadata → ${r.status}`);
  return parseCaps(r.json());
}

const noVersion = (u: string) => u.split("|")[0];
const opName = (s: string) => s.replace(/^\$/, "");

/** Only rest entries with mode = server count; client-mode entries say what the server calls, not what it serves. */
export function parseCaps(cs: any): Capabilities {
  const caps: Capabilities = { software: cs?.software, fhirVersion: cs?.fhirVersion, interactions: {}, searchParams: {}, operations: [], cs };
  const rests = (cs?.rest ?? []).filter((r: any) => (r.mode ?? "server") === "server");
  caps.interactions["*"] = [];
  for (const rest of rests) {
    caps.interactions["*"].push(...(rest.interaction ?? []).map((i: any) => i.code));
    for (const op of rest.operation ?? []) caps.operations.push(opName(op.name));
    for (const res of rest.resource ?? []) {
      caps.interactions[res.type] = (res.interaction ?? []).map((i: any) => i.code);
      const sp = (res.searchParam ?? []).map((p: any) => p.name);
      if ((res.searchInclude ?? []).length) sp.push("_include");
      if ((res.searchRevInclude ?? []).length) sp.push("_revinclude");
      caps.searchParams[res.type] = sp;
    }
    for (const p of rest.searchParam ?? []) for (const t of Object.keys(caps.searchParams)) caps.searchParams[t].push(p.name);
  }
  return caps;
}

// ------------------------------------------------------------------ features

export type Answer = { answer: "yes" } | { answer: "no"; reason: string } | { answer: "undeclared"; reason: string };

/** A mistake in the suite (unknown kind, code or flag) — not a server problem. */
export class FeatureError extends Error { name = "FeatureError"; }

export const TYPE_INTERACTIONS = ["read", "vread", "update", "patch", "delete", "history-instance", "history-type", "create", "search-type"];
export const SYSTEM_INTERACTIONS = ["transaction", "batch", "search-system", "history-system"];
/** CapabilityStatement.rest.resource flags and the values they may take ("bool" = true/false). */
export const FLAGS: Record<string, string[] | "bool"> = {
  versioning: ["no-version", "versioned", "versioned-update"],
  readHistory: "bool",
  updateCreate: "bool",
  conditionalCreate: "bool",
  conditionalUpdate: "bool",
  conditionalRead: ["not-supported", "modified-since", "not-match", "full-support"],
  conditionalDelete: ["not-supported", "single", "multiple"],
  referencePolicy: ["literal", "logical", "resolves", "enforced", "local"],
};
/** Search result parameters: servers usually support them without listing them. Not declared → run with a note. */
const RESULT_PARAMS = ["_count", "_sort", "_elements", "_summary", "_total", "_contained", "_containedType", "_include", "_revinclude", "_id", "_lastUpdated"];
const KINDS = ["interaction", "search", "op", "profile", "caps", "instantiates", "feature"];

export interface Feature { kind: string; type?: string; ref: string; value?: string; text: string }

/** "kind:[Type.]ref[=value]" → parts. Type = a capitalised name before the first dot (not part of a URL). */
export function parseFeature(text: string): Feature {
  const m = text.match(/^([a-z]+):(.+)$/s);
  if (!m || !KINDS.includes(m[1])) throw new FeatureError(`unknown feature "${text}" — use ${KINDS.map(k => k + ":").join(" ")}`);
  const kind = m[1];
  let rest = m[2], value: string | undefined;
  if (kind === "caps" || kind === "feature") {
    const eq = rest.lastIndexOf("=");
    if (eq > 0 && !rest.slice(eq).includes("/")) { value = rest.slice(eq + 1); rest = rest.slice(0, eq); }
  }
  let type: string | undefined;
  const t = rest.match(/^([A-Z][A-Za-z]+)\.(.+)$/s);
  if (t && kind !== "instantiates" && kind !== "feature") { type = t[1]; rest = t[2]; }
  return { kind, type, ref: rest, value, text };
}

/** Does the server declare this feature? Throws FeatureError for a mistake in the feature itself. */
export function checkFeature(text: string, caps: Capabilities): Answer {
  const f = parseFeature(text);
  const cs = caps.cs ?? {};
  const rests: any[] = (cs.rest ?? []).filter((r: any) => (r.mode ?? "server") === "server");
  const resource = (type: string) => rests.flatMap(r => r.resource ?? []).find((r: any) => r.type === type);
  const no = (reason: string): Answer => ({ answer: "no", reason: `CapabilityStatement: ${reason}` });
  const undeclared = (reason: string): Answer => ({ answer: "undeclared", reason: `not declared: ${reason}` });
  const yes: Answer = { answer: "yes" };
  const needType = () => { if (!f.type) throw new FeatureError(`"${text}": needs a resource type, e.g. ${f.kind}:Patient.${f.ref}`); return f.type; };

  switch (f.kind) {
    case "interaction": {
      if (!f.type) {
        if (!SYSTEM_INTERACTIONS.includes(f.ref)) throw new FeatureError(`unknown interaction "${f.ref}" — system level: ${SYSTEM_INTERACTIONS.join(", ")}; type level needs Type.code`);
        return rests.some(r => (r.interaction ?? []).some((i: any) => i.code === f.ref)) ? yes : no(`no system ${f.ref}`);
      }
      if (!TYPE_INTERACTIONS.includes(f.ref)) throw new FeatureError(`unknown interaction "${f.ref}" — one of ${TYPE_INTERACTIONS.join(", ")}`);
      const r = resource(f.type);
      if (!r) return no(`no ${f.type}`);
      return (r.interaction ?? []).some((i: any) => i.code === f.ref) ? yes : no(`no ${f.ref} on ${f.type}`);
    }
    case "search": {
      const type = needType();
      const r = resource(type);
      if (!r) return no(`no ${type}`);
      const params = [...(r.searchParam ?? []), ...rests.flatMap(x => x.searchParam ?? [])];
      const isUrl = /^https?:/.test(f.ref);
      if (params.some((p: any) => isUrl ? noVersion(p.definition ?? "") === noVersion(f.ref) : p.name === f.ref)) return yes;
      if (f.ref === "_include" && (r.searchInclude ?? []).length) return yes;
      if (f.ref === "_revinclude" && (r.searchRevInclude ?? []).length) return yes;
      if (RESULT_PARAMS.includes(f.ref)) return undeclared(`search param ${f.ref} on ${type}`);
      return no(`no search param ${f.ref} on ${type}`);
    }
    case "op": {
      const isUrl = /^https?:/.test(f.ref);
      const hit = (op: any) => isUrl ? noVersion(op.definition ?? "") === noVersion(f.ref) : opName(op.name ?? "") === opName(f.ref);
      if (rests.some(r => (r.operation ?? []).some(hit))) return yes;                 // system level counts for every type
      if (f.type) return (resource(f.type)?.operation ?? []).some(hit) ? yes : no(`no operation ${f.ref} on ${f.type}`);
      return rests.flatMap(r => r.resource ?? []).some((r: any) => (r.operation ?? []).some(hit)) ? yes : no(`no operation ${f.ref}`);
    }
    case "profile": {
      const type = needType();
      const r = resource(type);
      if (!r) return no(`no ${type}`);
      const all = [r.profile, ...(r.supportedProfile ?? [])].filter(Boolean).map(noVersion);
      return all.includes(noVersion(f.ref)) ? yes : no(`no profile ${f.ref} on ${type}`);
    }
    case "caps": {
      const type = needType();
      const allowed = FLAGS[f.ref];
      if (!allowed) throw new FeatureError(`unknown flag "${f.ref}" — one of ${Object.keys(FLAGS).join(", ")}`);
      if (f.value !== undefined && allowed !== "bool" && !allowed.includes(f.value)) throw new FeatureError(`"${text}": ${f.ref} is one of ${allowed.join(", ")}`);
      if (f.value !== undefined && allowed === "bool" && !["true", "false"].includes(f.value)) throw new FeatureError(`"${text}": ${f.ref} is true or false`);
      const r = resource(type);
      if (!r) return no(`no ${type}`);
      const v = r[f.ref];
      if (v === undefined) return undeclared(`${type}.${f.ref}`);
      const want = f.value;
      if (Array.isArray(v)) return want === undefined || v.includes(want) ? (v.length ? yes : no(`${type}.${f.ref} is empty`)) : no(`${type}.${f.ref} = ${v.join(",")}`);
      if (want === undefined) return v === false || v === "not-supported" || v === "no-version" ? no(`${type}.${f.ref} = ${v}`) : yes;
      return String(v) === want ? yes : no(`${type}.${f.ref} = ${v}`);
    }
    case "instantiates": {
      const all = [...(cs.instantiates ?? []), ...(cs.implementationGuide ?? [])].map(noVersion);
      return all.includes(noVersion(f.ref)) ? yes : no(`does not instantiate ${f.ref}`);
    }
    case "feature": {
      // HL7 Application Feature Framework: extension "feature" with sub-extensions definition + value, anywhere in the CS.
      const found: unknown[] = [];
      const walk = (x: any) => {
        if (Array.isArray(x)) return x.forEach(walk);
        if (!x || typeof x !== "object") return;
        if (typeof x.url === "string" && /\/StructureDefinition\/feature$/.test(x.url) && Array.isArray(x.extension)) {
          const def = x.extension.find((e: any) => e.url === "definition");
          if (def && noVersion(def.valueCanonical ?? def.valueUri ?? "") === noVersion(f.ref)) {
            const val = x.extension.find((e: any) => e.url === "value");
            found.push(val ? Object.entries(val).find(([k]) => k.startsWith("value"))?.[1] : true);
          }
        }
        for (const v of Object.values(x)) walk(v);
      };
      walk(cs);
      if (!found.length) return undeclared(`feature ${f.ref}`);
      const want = f.value ?? "true";
      return found.some(v => String(v) === want) ? yes : no(`feature ${f.ref} = ${found.map(String).join(",")}`);
    }
  }
  throw new FeatureError(`unknown feature "${text}"`);
}

/** Why a need is not met, or null if it is (or it is only undeclared). Used by the bun preload and the native framework.
 *  Besides the CapabilityStatement kinds: "restart", "sof.sql" (a method or field of a class server), "admin.x", "ext.x". */
export function unmet(need: string, caps: Capabilities, admin: Record<string, unknown>, ext: Record<string, unknown> = {}, server?: object): string | null {
  const kind = need.split(":")[0];
  if (!need.includes(":")) {
    if (kind.startsWith("admin.")) return typeof admin[kind.slice(6)] === "function" ? null : `server has no ${kind}`;
    if (kind.startsWith("ext.")) {   // "ext.sof" or "ext.sof.sql"
      const [name, fn] = kind.slice(4).split(".");
      const e = ext[name] as Record<string, unknown> | undefined;
      if (e == null) return `server has no extension ${name}`;
      return fn && typeof e[fn] !== "function" ? `server has no ${kind}` : null;
    }
    if (server) { // class servers: "restart", "sof", "sof.sql"
      let v: any = server;
      for (const part of kind.split(".")) v = v?.[part];
      return v == null ? `server has no ${kind}` : null;
    }
  }
  try {
    const a = checkFeature(need, caps);
    return a.answer === "no" ? a.reason : null;
  } catch (e) { return `unknown need "${need}": ${(e as Error).message}`; }
}
