// Shared helpers of the SQL on FHIR cases: $sql-run calls, $sql-export polling, row comparison, inline SQL artefacts.
import { is, type TestCtx } from "fhirtone";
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

/** Status and body of a raw response, for ctx.match: the body parsed as JSON, or the text itself when it is not
 *  JSON (so a mismatch shows what came back instead of a parse error). */
export function reply(r: { status: number; text: string }) {
  let body: unknown = r.text;
  try { body = json(r.text); } catch { /* not JSON: keep the text */ }
  return { status: r.status, body };
}

/** Rows compared as sets: order is not part of the result (the shared runner sorts too). */
export const canon = (rows: Row[]) => rows.map(r => JSON.stringify(Object.fromEntries(Object.entries(r).sort(([a], [b]) => a.localeCompare(b))))).sort();

/** The rows of a CSV text as arrays of fields: RFC 4180 quotes, CRLF or LF; a final line break ends the last row. */
export function csvRows(text: string): string[][] {
  const out: string[][] = [];
  let row: string[] = [], cur = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cur += '"'; i++; }
      else if (c === '"') quoted = false;
      else cur += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { row.push(cur); cur = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cur); out.push(row); row = []; cur = "";
    } else cur += c;
  }
  if (cur !== "" || row.length) { row.push(cur); out.push(row); }
  return out;
}

/** The server's FHIR base as an absolute URL without a trailing slash: where a relative request actually went. */
export async function baseUrl(ctx: TestCtx) {
  const r = await ctx.server.fetch("metadata");
  return r.url.replace(/\/metadata(?:[?#].*)?$/, "");
}

/** This guide's $sql-run definition: citing it claims every parameter (operations-capability.html, cap-4). */
export const SQLRUN = "http://hl7.org/fhir/uv/sql-on-fhir/OperationDefinition/SQLRun";

/** The $sql-run definition the CapabilityStatement cites: "guide" for this guide's (full support), otherwise the
 *  server's own OperationDefinition found by its url (cap-5), or null when there is none or it cannot be read. */
export async function sqlRunDefinition(ctx: TestCtx): Promise<"guide" | Row | null> {
  const cs = object(ctx.ok(await ctx.server.capabilities()));
  const op = rows(cs.rest).flatMap(r => rows(r.operation ?? [])).find(o => typeof o.name === "string" && /^\$?sql-run$/.test(o.name));
  if (typeof op?.definition !== "string") return null;
  const url = op.definition.split("|")[0];
  if (url === SQLRUN) return "guide";
  const r = await ctx.server.search("OperationDefinition", { url });
  if (r.status !== 200 || !r.body) return null;
  return rows(object(r.body).entry ?? []).map(e => e.resource).filter((d): d is Row => !!d && typeof d === "object")
    .find(d => d.resourceType === "OperationDefinition" && d.url === url) ?? null;
}

/** _format=fhir is optional (servers MAY support it, com-1): a 400 whose OperationOutcome names _format ends the test
 *  as unsupported. Any other answer is left to the test. */
export function skipIfNoFhirFormat(ctx: TestCtx, r: { status: number; text: string }) {
  if (r.status === 400 && /"_format"/.test(r.text)) ctx.unsupported("_format=fhir is optional (MAY) and this server rejects it");
}

/** The rows of a _format=fhir answer as objects: column name → its part without the name, e.g.
 *  { gender: { valueString: "female" }, n: { valueInteger: 2 } }. An SQL NULL has no part, so no key. */
export function fhirRows(body: unknown): Record<string, Row>[] {
  return rows(object(body).parameter ?? []).map(p => Object.fromEntries(rows(p.part ?? []).map(({ name, ...value }) => [string(name), value])));
}

/** An SQL integer in a _format=fhir row, as a ctx.match pattern (SQL to FHIR type mapping): INT is valueInteger,
 *  BIGINT (what COUNT(*) gives on many engines) is valueInteger64 (a JSON string), and a server that types every
 *  number as valueDecimal still carries the same value. Any of the three, with exactly this value. */
export const exactNumber = (n: number) => is.oneOf({ valueInteger: n }, { valueInteger64: String(n) }, { valueDecimal: n });

const LIBRARY_TYPES = "http://hl7.org/fhir/uv/sql-on-fhir/CodeSystem/LibraryTypesCodes";
const SQL_TEXT = "http://hl7.org/fhir/uv/sql-on-fhir/StructureDefinition/sql-text";

/** An inline SQLQuery Library: the SQL as base64 content.data (required) and as the sql-text extension, a depends-on
 *  relatedArtifact per dependency (canonical url → table label), and the declared parameters if any. */
export function sqlQuery(sql: string, dependsOn: { resource: string; label: string }[], parameter?: Row[]) {
  return {
    resourceType: "Library",
    meta: { profile: ["http://hl7.org/fhir/uv/sql-on-fhir/StructureDefinition/SQLQuery"] },
    status: "active",
    type: { coding: [{ system: LIBRARY_TYPES, code: "sql-query" }] },
    ...(parameter ? { parameter } : {}),
    relatedArtifact: dependsOn.map(d => ({ type: "depends-on", resource: d.resource, label: d.label })),
    content: [{ contentType: "application/sql", data: Buffer.from(sql).toString("base64"), extension: [{ url: SQL_TEXT, valueString: sql }] }],
  };
}

/** An inline SQLView Library: like an SQLQuery, with a canonical url (how other queries name it) and no parameters. */
export function sqlView(url: string, sql: string, dependsOn: { resource: string; label: string }[]) {
  return {
    ...sqlQuery(sql, dependsOn),
    url,
    meta: { profile: ["http://hl7.org/fhir/uv/sql-on-fhir/StructureDefinition/SQLView"] },
    type: { coding: [{ system: LIBRARY_TYPES, code: "sql-view" }] },
  };
}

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
