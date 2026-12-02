import type { Capabilities, Http } from "./types";

export async function readCaps(http: Http): Promise<Capabilities> {
  const r = await http.callGET("/metadata");
  if (r.status !== 200) throw new Error(`GET /metadata → ${r.status}`);
  const cs = r.json();
  const caps: Capabilities = { software: cs.software, fhirVersion: cs.fhirVersion, interactions: {}, searchParams: {}, operations: [] };
  for (const rest of cs.rest ?? []) {
    for (const op of rest.operation ?? []) caps.operations.push(op.name);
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

/** Why a need is not met, or null if it is. */
export function unmet(need: string, caps: Capabilities, admin: Record<string, unknown>, ext: Record<string, unknown> = {}): string | null {
  const [kind, rest] = need.includes(":") ? need.split(/:(.*)/s) : [need, ""];
  if (kind.startsWith("admin.")) return typeof admin[kind.slice(6)] === "function" ? null : `server has no ${kind}`;
  if (kind.startsWith("ext.")) {   // "ext.sof" or "ext.sof.sql"
    const [name, fn] = kind.slice(4).split(".");
    const e = ext[name] as Record<string, unknown> | undefined;
    if (e == null) return `server has no extension ${name}`;
    return fn && typeof e[fn] !== "function" ? `server has no ${kind}` : null;
  }
  if (kind === "interaction") {
    const [type, code] = rest.split(".");
    return caps.interactions[type]?.includes(code) ? null : `CapabilityStatement: no ${code} on ${type}`;
  }
  if (kind === "search") {
    const [type, param] = rest.split(/\.(.*)/s);
    if (["_count", "_id", "_sort", "_elements"].includes(param)) return null; // common params, often undeclared
    return caps.searchParams[type]?.includes(param) ? null : `CapabilityStatement: no search param ${param} on ${type}`;
  }
  if (kind === "op") return caps.operations.includes(rest) ? null : `CapabilityStatement: no operation ${rest}`;
  return `unknown need "${need}"`;
}
