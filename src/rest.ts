// REST request helpers for suites: the HTTP method is the name, the request is one object { path, query, headers,
// body } — named fields, no positional arguments — so a test
// reads as the request that goes over the wire. Put them on ctx.fns through the suite's suite.ts:
//
//   import { defineFns, rest } from "fhirtone";
//   export const suite = defineFns({ ...rest });
//   // cases/crud.ts
//   const r = await ctx.fns.post({
//     path: "Patient",
//     headers: { Prefer: "return=representation" },
//     body: { resourceType: "Patient", gender: "female" },
//   });
//   ctx.match(r, { status: 201, headers: { location: /Patient\// }, body: { id: ctx.is.Id } });
//
// Every call goes through ctx.server.fetch (relative paths resolve against the server base, auth is added, the
// exchange is recorded) and is a step of the test's report. Accept and Content-Type default to
// application/fhir+json; headers given by the test win. Helpers never assert: a 4xx/5xx is an answer, not an error.
import type { TestCtx } from "./suite";

/** An answer as a test reads it: status, headers, the raw text, and `body` parsed by its Content-Type —
 *  json / fhir+json → the value; ndjson → an array of the lines' values; text/csv → an array of row objects keyed
 *  by the header row; empty → null; anything else or unparseable → the text itself. `response` is the raw Response
 *  (already read), so ctx.ok(answer) works for preparation steps. */
export interface Answer<T = any> { status: number; headers: Headers; text: string; body: T; response: Response }

/** Query parameters by name; a list repeats the key: { _include: ["Observation:subject", "Observation:encounter"] }. */
export type Query = Record<string, string | number | boolean | (string | number | boolean)[]>;

/** A request: the path relative to the server base, the query (GET only), headers and the body (an object is sent as JSON). */
export interface Req { path: string; query?: Query; headers?: Record<string, string>; body?: unknown }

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
  return { status: r.status, headers: r.headers, text, body, response: r };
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

/** GET [base]/<path>?<query>: get({ path: "Patient/123" }), get({ path: "Patient", query: { identifier: "urn:x|1", _count: 5 } }). */
export const get = (ctx: TestCtx, req: Omit<Req, "body">) =>
  send(ctx, "GET", url(req.path, req.query ?? {}), undefined, req.headers ?? {});
/** POST [base]/<path> with a body (an object is sent as JSON): post({ path: "Patient", body: { resourceType: "Patient" } }). */
export const post = (ctx: TestCtx, req: Omit<Req, "query">) =>
  send(ctx, "POST", req.path, req.body, req.headers ?? {});
/** PUT [base]/<path> with a body: put({ path: "Patient/123", headers: { "If-Match": etag }, body: { resourceType: "Patient", id: "123" } }). */
export const put = (ctx: TestCtx, req: Omit<Req, "query">) =>
  send(ctx, "PUT", req.path, req.body, req.headers ?? {});
/** PATCH [base]/<path>: a JSON Patch needs headers { "Content-Type": "application/json-patch+json" }. */
export const patch = (ctx: TestCtx, req: Omit<Req, "query">) =>
  send(ctx, "PATCH", req.path, req.body, req.headers ?? {});
/** DELETE [base]/<path>: delete({ path: "Patient/123" }). */
const del = (ctx: TestCtx, req: Omit<Req, "query" | "body">) =>
  send(ctx, "DELETE", req.path, undefined, req.headers ?? {});

// One request + one match, for tests that need nothing else from the answer: the request as an object, then the
// expected answer as an object — both read like the HTTP exchange. They run ctx.match(answer, expect) — a mismatch
// fails the test — and return the answer. One step in the report.
//   await ctx.fns.matchGet({ path: "Patient/pt-1" }, { status: 200, body: { id: "pt-1" } });
//   await ctx.fns.matchPost(
//     { path: "Patient", headers: { Prefer: "return=minimal" }, body: { resourceType: "Patient" } },
//     { status: 201, headers: { location: /Patient\// } },
//   );
const checked = (ctx: TestCtx, expect: unknown) => (a: Answer) => { ctx.match(a, expect); return a; };
/** GET then ctx.match(answer, expect): matchGet({ path: "Patient/pt-1" }, { status: 200, body: { id: "pt-1" } }). */
export const matchGet = (ctx: TestCtx, req: Omit<Req, "body">, expect: unknown) =>
  get(ctx, req).then(checked(ctx, expect));
/** POST then ctx.match(answer, expect): matchPost({ path: "Patient", body: resource }, { status: 201 }). */
export const matchPost = (ctx: TestCtx, req: Omit<Req, "query">, expect: unknown) =>
  post(ctx, req).then(checked(ctx, expect));
/** PUT then ctx.match(answer, expect): matchPut({ path, headers: { "If-Match": etag }, body }, { status: 200 }). */
export const matchPut = (ctx: TestCtx, req: Omit<Req, "query">, expect: unknown) =>
  put(ctx, req).then(checked(ctx, expect));
/** PATCH then ctx.match(answer, expect). */
export const matchPatch = (ctx: TestCtx, req: Omit<Req, "query">, expect: unknown) =>
  patch(ctx, req).then(checked(ctx, expect));
/** DELETE then ctx.match(answer, expect): matchDelete({ path: "Patient/pt-1" }, { status: { $enum: [200, 204] } }). */
export const matchDelete = (ctx: TestCtx, req: Omit<Req, "query" | "body">, expect: unknown) =>
  del(ctx, req).then(checked(ctx, expect));

/** The REST helpers for defineFns: get, post, put, patch, delete and their match* forms. */
export const rest = { get, post, put, patch, delete: del, matchGet, matchPost, matchPut, matchPatch, matchDelete };
