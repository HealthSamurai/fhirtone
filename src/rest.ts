// REST request helpers for suites: the HTTP method is the name, the path and the body are the arguments, so a test
// reads as the request that goes over the wire. Put them on ctx.fns through the suite's suite.ts:
//
//   import { defineFns, rest } from "fhirtone";
//   export const suite = defineFns({ ...rest });
//   // cases/crud.ts
//   const r = await ctx.fns.post("Patient", { resourceType: "Patient", gender: "female" }, { Prefer: "return=representation" });
//   ctx.match(r, { status: 201, headers: { location: /Patient\// }, body: { id: ctx.is.Id } });
//
// Every call goes through ctx.server.fetch (relative paths resolve against the server base, auth is added, the
// exchange is recorded) and is a step of the test's report. Accept and Content-Type default to
// application/fhir+json; headers given by the test win. Helpers never assert: a 4xx/5xx is an answer, not an error.
import type { TestCtx } from "./suite";

/** An answer as a test reads it: status, headers, the raw text, and `body` parsed by its Content-Type —
 *  json / fhir+json → the value; ndjson → an array of the lines' values; text/csv → an array of row objects keyed
 *  by the header row; empty → null; anything else or unparseable → the text itself. */
export interface Answer<T = any> { status: number; headers: Headers; text: string; body: T }

/** Query parameters by name; a list repeats the key: { _include: ["Observation:subject", "Observation:encounter"] }. */
export type Query = Record<string, string | number | boolean | (string | number | boolean)[]>;

export async function answer(r: Response): Promise<Answer> {
  const text = await r.text();
  const type = r.headers.get("content-type") ?? "";
  let body: unknown = text.trim() ? text : null;
  try {
    if (!text.trim()) body = null;
    else if (/ndjson/.test(type)) body = text.split("\n").filter(l => l.trim()).map(l => JSON.parse(l));
    else if (/json/.test(type) || /^\s*[[{]/.test(text)) body = JSON.parse(text);
    else if (/text\/csv/.test(type)) body = csv(text);
  } catch { body = text; }
  return { status: r.status, headers: r.headers, text, body };
}

function csv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [], cur = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c === '"' && text[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') quoted = false; else cur += c; }
    else if (c === '"') quoted = true;
    else if (c === ",") { row.push(cur); cur = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && text[i + 1] === "\n") i++; row.push(cur); rows.push(row); row = []; cur = ""; }
    else cur += c;
  }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  const [head, ...data] = rows;
  return head ? data.map(r => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ""]))) : [];
}

function url(path: string, query: Query = {}) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) for (const one of Array.isArray(v) ? v : [v]) q.append(k, String(one));
  const s = q.toString();
  return s ? `${path}${path.includes("?") ? "&" : "?"}${s}` : path;
}

async function send(ctx: TestCtx, method: string, path: string, body: unknown, headers: Record<string, string>): Promise<Answer> {
  const h: Record<string, string> = { accept: "application/fhir+json", ...headers };
  const init: RequestInit = { method, headers: h };
  if (body !== undefined) {
    if (!Object.keys(h).some(k => k.toLowerCase() === "content-type")) h["content-type"] = "application/fhir+json";
    init.body = typeof body === "string" ? body : JSON.stringify(body);
  }
  return answer(await ctx.server.fetch(path, init) as unknown as Response);
}

/** GET [base]/<path>?<query>: get("Patient/123"), get("Patient", { identifier: "urn:x|1", _count: 5 }). */
export const get = (ctx: TestCtx, path: string, query: Query = {}, headers: Record<string, string> = {}) =>
  send(ctx, "GET", url(path, query), undefined, headers);
/** POST [base]/<path> with a body (an object is sent as JSON): post("Patient", { resourceType: "Patient" }), post("", bundle). */
export const post = (ctx: TestCtx, path: string, body: unknown, headers: Record<string, string> = {}) =>
  send(ctx, "POST", path, body, headers);
/** PUT [base]/<path> with a body: put("Patient/123", { resourceType: "Patient", id: "123" }, { "If-Match": 'W/"1"' }). */
export const put = (ctx: TestCtx, path: string, body: unknown, headers: Record<string, string> = {}) =>
  send(ctx, "PUT", path, body, headers);
/** PATCH [base]/<path>: a JSON Patch needs { "Content-Type": "application/json-patch+json" }. */
export const patch = (ctx: TestCtx, path: string, body: unknown, headers: Record<string, string> = {}) =>
  send(ctx, "PATCH", path, body, headers);
/** DELETE [base]/<path>: delete("Patient/123"). */
const del = (ctx: TestCtx, path: string, headers: Record<string, string> = {}) =>
  send(ctx, "DELETE", path, undefined, headers);

/** The REST helpers for defineFns: get, post, put, patch, delete. */
export const rest = { get, post, put, patch, delete: del };
