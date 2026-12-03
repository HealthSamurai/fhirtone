// Shared helpers of the SQL on FHIR cases: $sql-run calls, $sql-export polling, row comparison.
import { type TestCtx } from "fhirtone";
import { json, object, rows, string, type Row } from "./json";
export const U = "http://fhirtone.dev/sof";
export const VD = "ViewDefinition/ftsof-patients";
export const P = (parameter: unknown[]) => ({ resourceType: "Parameters", parameter });

/** GET $sql-run with query parameters (repeated keys allowed). Raw response, body as text. */
export async function run(ctx: TestCtx, q: [string, string][], headers: Record<string, string> = {}) {
  const r = await ctx.server.fetch(`$sql-run?${new URLSearchParams(q)}`, { headers: { accept: "*/*", ...headers } });
  return { status: r.status, headers: r.headers, text: await r.text() };
}
/** POST $sql-run with a Parameters body. */
export async function runPost(ctx: TestCtx, parameter: unknown[], headers: Record<string, string> = {}) {
  const r = await ctx.server.fetch("$sql-run", { method: "POST", body: JSON.stringify(P(parameter)), headers: { accept: "*/*", ...headers } });
  return { status: r.status, headers: r.headers, text: await r.text() };
}


/** Rows compared as sets: order is not part of the result (the shared runner sorts too). */
export const canon = (rows: Row[]) => rows.map(r => JSON.stringify(Object.fromEntries(Object.entries(r).sort(([a], [b]) => a.localeCompare(b))))).sort();


export function subject(name: string, ref: string) {
  return { name: "subject", part: [{ name: "name", valueString: name }, { name: "subjectReference", valueReference: { reference: ref } }] };
}

export function outputPart(output: Row | undefined, part: string, field: string) {
  const p = rows(output?.part).find(p => p.name === part);
  return string(p?.[field]);
}

/** Kick off, poll until 303, follow to the manifest. Returns its output parameters. */
export async function exportJob(ctx: TestCtx, parameter: unknown[], headers: Record<string, string> = {}) {
  const k = await ctx.server.fetch("$sql-export", { method: "POST", headers: { prefer: "respond-async", ...headers }, body: JSON.stringify(P(parameter)) });
  ctx.match(k, { status: 202, headers: { "content-location": ctx.is.String } });
  const status = string(k.headers.get("content-location"));
  const done = await ctx.eventually(async () => {
    const s = await ctx.server.fetch(status, { redirect: "manual" });
    if (s.status === 202) throw new Error("still 202");
    return s;
  }, { timeoutMs: 50_000, everyMs: 300 });
  ctx.match(done, { status: 303, headers: { location: ctx.is.String } });
  const m = await ctx.server.request("GET", string(done.headers.get("location")));
  ctx.match(m, { status: 200, body: { resourceType: "Parameters", parameter: ctx.is.contains({ name: "status", valueCode: "completed" }) } });
  return rows(object(ctx.ok(m)).parameter).filter(p => p.name === "output");
}
