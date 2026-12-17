// Shared helpers of the SQL on FHIR cases: $sql-run calls, $sql-export polling, row comparison, inline SQL artefacts.
import { is, type TestCtx } from "fhirtone";
import { json, object, rows, string, type Row } from "./json";
export const U = "http://fhirtone.dev/sof";
export const VD = "ViewDefinition/ftsof-patients";
export const P = (parameter: unknown[]) => ({ resourceType: "Parameters", parameter });

/** An answer as a test reads it: status, headers, the raw text, and `body` parsed by its Content-Type —
 *  json / fhir+json → the value, ndjson → an array of the lines' values, csv → an array of row objects keyed by
 *  the header row (values as strings), anything else or unparseable → the text itself. */
export interface Answer { status: number; headers: Headers; text: string; body: unknown }

export function answer(status: number, headers: Headers, text: string): Answer {
  const type = headers.get("content-type") ?? "";
  let body: unknown = text;
  try {
    if (/ndjson/.test(type)) body = text.split("\n").filter(l => l.trim()).map(l => JSON.parse(l));
    else if (/json/.test(type)) body = JSON.parse(text);
    else if (/text\/csv/.test(type)) {
      const [head, ...data] = csvRows(text);
      body = head ? data.map(r => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ""]))) : [];
    } else if (text.trim().startsWith("{") || text.trim().startsWith("[")) body = JSON.parse(text);
  } catch { body = text; }
  return { status, headers, text, body };
}

/** Query parameters by name; a list repeats the key: { patient: ["Patient/a", "Patient/b"] }. */
export type Query = Record<string, string | string[]>;

/** A request: the path relative to the server base, the query (GET only), headers and the body. */
export interface Req { path: string; query?: Query; headers?: Record<string, string>; body?: unknown }

/** GET [base]/<path>?<query>: get({ path: "$sql-run", query: { subjectReference: VD, _format: "json" } }). Accept
 *  defaults to any type (the operation answers csv, ndjson, …). The answer with its body parsed (see Answer). */
export async function get(ctx: TestCtx, { path, query = {}, headers = {} }: Omit<Req, "body">): Promise<Answer> {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) for (const one of Array.isArray(v) ? v : [v]) q.append(k, one);
  const r = await ctx.server.fetch(`${path}${[...q].length ? "?" + q : ""}`, { headers: { accept: "*/*", ...headers } });
  return answer(r.status, r.headers, await r.text());
}

/** POST [base]/<path> with a JSON body (an object, sent as application/fhir+json):
 *  post({ path: "$sql-run", body: { resourceType: "Parameters", parameter: [...] } }). The answer with its body parsed. */
export async function post(ctx: TestCtx, { path, body, headers = {} }: Omit<Req, "query">): Promise<Answer> {
  const r = await ctx.server.fetch(path, { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body), headers: { accept: "*/*", ...headers } });
  return answer(r.status, r.headers, await r.text());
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

/** This guide's $sql-run and $sql-export definitions: citing one claims every parameter (operations-capability.html, cap-4). */
export const SQLRUN = "http://hl7.org/fhir/uv/sql-on-fhir/OperationDefinition/SQLRun";
export const SQLEXPORT = "http://hl7.org/fhir/uv/sql-on-fhir/OperationDefinition/SQLExport";

/** The definition the CapabilityStatement cites for $sql-run or $sql-export: "guide" for this guide's (full support),
 *  otherwise the server's own OperationDefinition found by its url (cap-5), or null when there is none or it cannot be read. */
export async function operationDefinition(ctx: TestCtx, code: "sql-run" | "sql-export"): Promise<"guide" | Row | null> {
  const cs = object(ctx.ok(await ctx.server.capabilities()));
  const op = rows(cs.rest).flatMap(r => rows(r.operation ?? [])).find(o => typeof o.name === "string" && o.name.replace(/^\$/, "") === code);
  if (typeof op?.definition !== "string") return null;
  const url = op.definition.split("|")[0];
  if (url === (code === "sql-run" ? SQLRUN : SQLEXPORT)) return "guide";
  const r = await ctx.server.search("OperationDefinition", { url });
  if (r.status !== 200 || !r.body) return null;
  return rows(object(r.body).entry ?? []).map(e => e.resource).filter((d): d is Row => !!d && typeof d === "object")
    .find(d => d.resourceType === "OperationDefinition" && d.url === url) ?? null;
}

/** The $sql-run definition the CapabilityStatement cites; see operationDefinition. */
export const sqlRunDefinition = (ctx: TestCtx) => operationDefinition(ctx, "sql-run");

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

/** A $sql-export subject repetition naming its output and the artefact by subjectReference. */
export function subject(name: string, ref: string) {
  return { name: "subject", part: [{ name: "name", valueString: name }, { name: "subjectReference", valueReference: { reference: ref } }] };
}

export function outputPart(output: Row | undefined, part: string, field: string) {
  const p = rows(output?.part).find(p => p.name === part);
  return string(p?.[field]);
}

/** The first parameter with this name in a Parameters resource, or undefined (also when the value is no object). */
export function param(resource: unknown, name: string): Row | undefined {
  if (!resource || typeof resource !== "object" || !Array.isArray((resource as Row).parameter)) return undefined;
  return rows((resource as Row).parameter).find(p => p.name === name);
}

/** POST [base]/$sql-export with Prefer: respond-async (unless headers override it) and the body
 *  { resourceType: "Parameters", parameter }. The answer with its body parsed (see Answer). A rejection is
 *  synchronous, so this is the whole answer for a bad request. */
export async function kickOff(ctx: TestCtx, parameter: unknown[], headers: Record<string, string> = {}): Promise<Answer> {
  const h = new Headers({ prefer: "respond-async", ...headers });
  if (!h.get("prefer")) h.delete("prefer"); // prefer: "" sends no Prefer header at all
  const r = await ctx.server.fetch("$sql-export", { method: "POST", headers: h, body: JSON.stringify(P(parameter)) });
  return answer(r.status, r.headers, await r.text());
}

/** Poll a status URL (redirects not followed) until it stops answering 202; the last response, body as text. */
export async function pollDone(ctx: TestCtx, statusUrl: string) {
  const s = await ctx.eventually(async () => {
    const r = await ctx.server.fetch(statusUrl, { redirect: "manual" });
    if (r.status === 202) throw new Error("still 202");
    return r;
  }, { timeoutMs: 50_000, everyMs: 300 });
  return { status: s.status, headers: s.headers, text: await s.text() };
}

/** A whole $sql-export job: kick off (202 + Content-Location), poll until 303 + Location, GET the manifest (200,
 *  status completed). Returns the kick-off body, the status and result URLs, the manifest and its output entries. */
export async function exportRun(ctx: TestCtx, parameter: unknown[], headers: Record<string, string> = {}) {
  const k = await kickOff(ctx, parameter, headers);
  ctx.match(k, { status: 202 });
  ctx.match(k.headers, { "content-location": ctx.is.String });
  const statusUrl = string(k.headers.get("content-location"));
  const done = await pollDone(ctx, statusUrl);
  ctx.match(done, { status: 303 });
  ctx.match(done.headers, { location: ctx.is.String });
  const resultUrl = string(done.headers.get("location"));
  const m = await ctx.server.request("GET", resultUrl);
  ctx.match(m, { status: 200, body: { resourceType: "Parameters", parameter: ctx.is.contains({ name: "status", valueCode: "completed" }) } });
  const manifest = object(ctx.ok(m));
  // the kick-off body is optional (com-19): null when there is none
  const accepted: unknown = k.body && typeof k.body === "object" ? k.body : null;
  return { accepted, statusUrl, resultUrl, manifest, outputs: rows(manifest.parameter).filter(p => p.name === "output") };
}

/** Kick off, poll until 303, follow to the manifest. Returns its output parameters. */
export async function exportJob(ctx: TestCtx, parameter: unknown[], headers: Record<string, string> = {}) {
  return (await exportRun(ctx, parameter, headers)).outputs;
}

/** The location of the output entry with this name (the first one when partitioned); fails when there is none. */
export function outputUrl(ctx: TestCtx, outputs: Row[], name: string) {
  const o = outputs.find(o => outputPart(o, "name", "valueString") === name);
  ctx.expect(o, `output entry named ${name} (have ${outputs.map(o => outputPart(o, "name", "valueString")).join(", ")})`).toBeDefined();
  return outputPart(o, "location", "valueUri");
}

/** GET an export file (any media type). The answer with its body parsed by its Content-Type (see Answer). */
export async function download(ctx: TestCtx, url: string): Promise<Answer> {
  const r = await ctx.server.fetch(url, { headers: { accept: "*/*" } });
  return answer(r.status, r.headers, await r.text());
}
