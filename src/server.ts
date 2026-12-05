// FHIRServer — the base class of a server under test (docs/server.md).
// A server is a subclass in fhirtone/servers/<id>/server.ts. Only fetch() is required; everything else has a
// default built on fetch. Tests see the instance as `server`.
import { readFileSync } from "node:fs";
import { expandFiles } from "./import-files";
import type { Resource } from "./types";

export interface StartOpts {
  /** Free host port picked by the runner; more ports — port+1 … port+9 are reserved too. */
  port: number;
  /** Unique per run; use it as the docker compose project name. */
  runId: string;
  /** The server folder (docker-compose.yaml lives here). */
  dir: string;
  log(msg: string): void;
}

export interface FHIRResponse<T = unknown> {
  status: number;
  headers: Headers;
  /** Parsed JSON, or null when the body is empty or not JSON. */
  body: T | null;
  text: string;
  response: Response;
}

export interface RequestOpts { headers?: Record<string, string> }
export type SearchParams = Record<string, string | number | (string | number)[]> | URLSearchParams;
export interface ImportResult { count: number; ids?: Record<string, string> }

/** Fields that fhirtone's search, paging and transaction helpers consume. Entries stay plain JSON. */
export interface Bundle<T extends Resource = Resource> extends Resource {
  resourceType: "Bundle";
  type: string;
  total?: number;
  link?: { relation: string; url: string }[];
  entry?: { resource?: T; fullUrl?: string; search?: { mode?: string }; response?: { status?: string; location?: string } }[];
}

/** Relative URL → against the FHIR base ("Patient/1", "/Patient/1", "metadata"); absolute and Request unchanged. */
export function resolve(base: string, input: RequestInfo | URL): string | Request {
  if (input instanceof Request) return input;
  const s = input.toString();
  if (/^[a-z][a-z0-9+.-]*:/i.test(s)) return s;
  return base.replace(/\/$/, "") + "/" + s.replace(/^\//, "");
}

/** Thrown by server.resources.* on a non-2xx answer. In a beforeAll it turns the tests into "error". */
export class FHIRError extends Error {
  constructor(public what: string, public response: FHIRResponse) {
    super(`${what}: ${response.status}${outcomeText(response.body) ? " — " + outcomeText(response.body) : response.text ? " — " + response.text.slice(0, 300) : ""}`);
  }
}
function record(x: unknown): Record<string, unknown> {
  return x !== null && typeof x === "object" ? x as Record<string, unknown> : {};
}
function outcomeText(body: unknown): string {
  const b = record(body);
  if (b.resourceType !== "OperationOutcome" || !Array.isArray(b.issue)) return "";
  return b.issue.map(value => { const i = record(value); return i.diagnostics ?? record(i.details).text ?? i.code; })
    .filter(x => typeof x === "string").join("; ").slice(0, 500);
}
function requireBody<T>(what: string, r: FHIRResponse<T>): T {
  if (r.body === null) throw new Error(`${what}: expected a JSON response body`);
  return r.body;
}

const ok = (r: FHIRResponse) => r.status >= 200 && r.status < 300;

export abstract class FHIRServer {
  /** Set by fhirtone: the folder name under fhirtone/servers/. */
  id = "";
  title?: string;

  // ---------------------------------------------------------------- lifecycle

  start?(opts: StartOpts): Promise<void>;
  restart?(): Promise<void>;
  stop?(): Promise<void>;

  /** Resolve when fetch("metadata") answers 200; throw after timeoutMs. */
  async ready(opts: { timeoutMs?: number } = {}): Promise<void> {
    const ms = opts.timeoutMs ?? 300_000;
    const until = Date.now() + ms;
    let last = "metadata request did not complete";
    const ac = new AbortController();
    let timer: Timer | undefined;
    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(() => { reject(new Error(`${this.id}: not ready after ${ms} ms (${last})`)); ac.abort(); }, ms);
    });
    try {
      await Promise.race([deadline, (async () => {
        while (!ac.signal.aborted && Date.now() < until) {
          try {
            const r = await this.fetch("metadata", { headers: { accept: "application/fhir+json" }, signal: ac.signal });
            await r.body?.cancel();
            if (r.status === 200) return;
            last = `status ${r.status}`;
          } catch (e) { last = (e as Error).message; }
          if (!ac.signal.aborted) await Bun.sleep(Math.max(0, Math.min(1000, until - Date.now())));
        }
        throw new Error(`${this.id}: not ready after ${ms} ms (${last})`);
      })()]);
    } finally { clearTimeout(timer); ac.abort(); }
  }

  /** Name and version from CapabilityStatement.software. */
  async version(): Promise<{ name: string; version: string }> {
    const cs = (await this.capabilities()).body;
    const sw = record(cs?.software);
    return { name: typeof sw.name === "string" ? sw.name : this.id, version: typeof sw.version === "string" ? sw.version : "" };
  }

  // ---------------------------------------------------------------- requests

  /** Exactly the JS fetch. Relative URLs resolve against the server's FHIR base; auth is added inside. */
  abstract fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>;

  /** Runner hook, called only after a fixture write commits (including updates to existing ids). */
  onImportWrite?(type: string, id: string): void;

  /** Optional, for subscription suites: make a SubscriptionTopic that fires (at least) when a resource of this type
   *  is created, and return its canonical URL. FHIR R4 has no standard way to define a topic, so the adapter knows
   *  how; suites gate on the feature "subscriptionTopic". Create through this.fetch so the run records and deletes it. */
  subscriptionTopic?(opts: { resource: string }): Promise<string>;

  /** Optional, for the SQL on FHIR engine tests on a server without $sql-run: run a ViewDefinition over the given
   *  resources the server's own way (Aidbox: the pre-ballot ViewDefinition/$run) and return the raw response, rows in
   *  `format`. Suites gate on "op:sql-run or viewRun"; define it only when the server has no $sql-run. Call through
   *  this.fetch so the run records it. */
  viewRun?(opts: { view: Resource; resources: Resource[]; format: "json" | "ndjson" | "csv" }): Promise<Response>;

  /** Remove one tracked fixture or created resource. Adapters without DELETE can use their store. */
  async cleanupResource(type: string, id: string): Promise<void> {
    const r = await this.delete(type, id);
    if (!ok(r) && r.status !== 404 && r.status !== 410) throw new FHIRError(`cleanup ${type}/${id}`, r);
  }

  // ---------------------------------------------------------------- data

  /** Delete all resources of the given types (default: every type in CapabilityStatement), with history where possible.
   *  Default: search + DELETE each hit, then $expunge if the server has it. */
  async truncate(types?: string[]): Promise<void> {
    const list = types ?? ((await this.capabilities<Resource & {rest?: {resource?: {type: string}[]}[]}>()).body?.rest?.[0]?.resource ?? []).map(r => r.type);
    for (const type of list) {
      for (let guard = 0; guard < 1000; guard++) {
        const r = await this.search(type, { _count: 100, _elements: "id" });
        if (!ok(r)) throw new FHIRError(`truncate ${type}: search`, r);
        const ids = (r.body?.entry ?? []).map(e => e.resource?.id).filter((id): id is string => !!id);
        if (!ids.length) break;
        for (const id of ids) {
          const d = await this.delete(type, id);
          if (!ok(d) && d.status !== 404 && d.status !== 410) throw new FHIRError(`truncate ${type}/${id}`, d);
        }
      }
      const x = await this.operation("$expunge", { type, params: { resourceType: "Parameters", parameter: [{ name: "expungeDeletedResources", valueBoolean: true }] } });
      void x; // best effort: most servers do not have it
    }
  }

  /** Load NDJSON files (paths relative to the suite folder, globs, or http(s) URLs), keeping ids.
   *  Default: chunks of 500 → transaction Bundles of PUTs. */
  async import(files: string[]): Promise<ImportResult> {
    let count = 0;
    let chunk: Resource[] = [];
    const flush = async () => {
      if (!chunk.length) return;
      await this.putAll(chunk);
      for (const r of chunk) this.onImportWrite?.(r.resourceType, r.id!);
      count += chunk.length;
      chunk = [];
    };
    for (const f of await expandFiles(files)) {
      let text: string;
      if (/^https?:/.test(f)) {
        const response = await fetch(f);
        if (!response.ok) throw new Error(`import ${f}: HTTP ${response.status}`);
        text = await response.text();
      } else text = readFileSync(f, "utf8");
      for (const [i, line] of text.split("\n").entries()) {
        if (!line.trim()) continue;
        const res = JSON.parse(line);
        if (!res || typeof res.resourceType !== "string" || !/^[A-Z][A-Za-z0-9]*$/.test(res.resourceType) || typeof res.id !== "string" || !/^[A-Za-z0-9.-]{1,64}$/.test(res.id))
          throw new Error(`import ${f}:${i + 1}: expected a resourceType and FHIR id for PUT`);
        chunk.push(res);
        if (chunk.length >= 500) await flush();
      }
    }
    await flush();
    return { count };
  }

  /** PUT resources by id in one transaction. Used by the default import(). */
  protected async putAll(resources: Resource[]): Promise<void> {
    const r = await this.transaction({
      resourceType: "Bundle", type: "transaction",
      entry: resources.map(res => ({ resource: res, request: { method: "PUT", url: `${res.resourceType}/${res.id}` } })),
    });
    if (!ok(r)) throw new FHIRError(`import (${resources.length} resources)`, r);
    const bundle = r.body;
    if (bundle?.resourceType !== "Bundle" || bundle.type !== "transaction-response" ||
        !Array.isArray(bundle.entry) || bundle.entry.length !== resources.length)
      throw new Error(`import: expected a transaction-response with ${resources.length} entries`);
    for (const [i, entry] of bundle.entry.entries()) {
      const response = entry?.response;
      if (!/^2\d\d(?:\s|$)/.test(response?.status ?? "")) {
        const detail = outcomeText(record(response).outcome);
        throw new Error(`import PUT ${resources[i].resourceType}/${resources[i].id}: ${response?.status ?? "missing entry status"}${detail ? " — " + detail : ""}`);
      }
    }
  }

  // ---------------------------------------------------------------- exact FHIR interactions: one request, full response

  /** One FHIR request through fetch; the body is parsed when it is JSON. */
  async request<T = unknown>(method: string, url: string, body?: unknown, opts: RequestOpts & { contentType?: string } = {}): Promise<FHIRResponse<T>> {
    const headers: Record<string, string> = { accept: "application/fhir+json" };
    if (body !== undefined) headers["content-type"] = opts.contentType ?? "application/fhir+json";
    const response = await this.fetch(url, {
      method, headers: { ...headers, ...opts.headers },
      body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
    });
    const text = await response.text();
    let parsed: T | null = null;
    if (text.trim()) try { parsed = JSON.parse(text); } catch {}
    return { status: response.status, headers: response.headers, body: parsed, text, response };
  }

  read<T extends Resource = Resource>(type: string, id: string, opts?: RequestOpts) { return this.request<T>("GET", `${type}/${id}`, undefined, opts); }
  vread<T extends Resource = Resource>(type: string, id: string, vid: string, opts?: RequestOpts) { return this.request<T>("GET", `${type}/${id}/_history/${vid}`, undefined, opts); }
  create<T extends Resource>(resource: T, opts?: RequestOpts) { return this.request<T & Resource>("POST", resource.resourceType, resource, opts); }
  update<T extends Resource>(resource: T, opts?: RequestOpts) {
    if (!resource.id) throw new Error("update: the resource has no id");
    return this.request<T & Resource>("PUT", `${resource.resourceType}/${resource.id}`, resource, opts);
  }
  /** JSON Patch (an array) or FHIRPath Patch (a Parameters resource). */
  patch<T extends Resource = Resource>(type: string, id: string, patch: unknown, opts?: RequestOpts) {
    const contentType = Array.isArray(patch) ? "application/json-patch+json" : "application/fhir+json";
    return this.request<T>("PATCH", `${type}/${id}`, patch, { ...opts, contentType });
  }
  delete(type: string, id: string, opts?: RequestOpts) { return this.request("DELETE", `${type}/${id}`, undefined, opts); }
  search<T extends Resource = Resource>(type: string | null, params?: SearchParams, opts?: RequestOpts) {
    const q = query(params);
    return this.request<Bundle<T>>("GET", `${type ?? ""}${q ? "?" + q : ""}` || "?", undefined, opts);
  }
  history(type?: string, id?: string, params?: SearchParams, opts?: RequestOpts) {
    const q = query(params);
    return this.request<Bundle>("GET", [type, id, "_history"].filter(Boolean).join("/") + (q ? "?" + q : ""), undefined, opts);
  }
  transaction(bundle: unknown, opts?: RequestOpts) { return this.request<Bundle>("POST", "", bundle, opts); }
  batch(bundle: unknown, opts?: RequestOpts) { return this.request<Bundle>("POST", "", bundle, opts); }
  /** "$validate" or "validate". A resource in params → POST it; plain params → GET with a query (or POST when method says). */
  operation<T = unknown>(name: string, at: { type?: string; id?: string; params?: unknown; method?: string } = {}, opts?: RequestOpts) {
    const path = [at.type, at.id, name.startsWith("$") ? name : "$" + name].filter(Boolean).join("/");
    const isResource = !!(at.params && typeof at.params === "object" && "resourceType" in (at.params as object));
    const method = at.method ?? (isResource ? "POST" : "GET");
    if (method === "GET") { const q = query(at.params as SearchParams); return this.request<T>("GET", path + (q ? "?" + q : ""), undefined, opts); }
    return this.request<T>(method, path, at.params, opts);
  }
  capabilities<T extends Resource = Resource>(opts?: RequestOpts) { return this.request<T>("GET", "metadata", undefined, opts); }

  // ---------------------------------------------------------------- resources: setup helpers — resource or throw

  /** Helpers for setup: return the resource, throw FHIRError on non-2xx. A server may override them. */
  get resources() {
    const s = this;
    const must = async <T>(what: string, p: Promise<FHIRResponse<T>>) => { const r = await p; if (!ok(r)) throw new FHIRError(what, r); return r; };
    const pref = { headers: { Prefer: "return=representation" } };
    return {
      async create<T extends Resource>(resource: T): Promise<T & Resource> {
        const r = await must(`create ${resource.resourceType}`, s.create(resource, pref));
        return r.body ?? (await s.resources.read<T>(resource.resourceType, locationId(r)));
      },
      async read<T extends Resource = Resource>(type: string, id: string): Promise<T> {
        return requireBody(`read ${type}/${id}`, await must(`read ${type}/${id}`, s.read<T>(type, id)));
      },
      async update<T extends Resource>(resource: T): Promise<T & Resource> {
        const r = await must(`update ${resource.resourceType}/${resource.id}`, s.update(resource, pref));
        return r.body ?? (await s.resources.read<T>(resource.resourceType, resource.id!));
      },
      async delete(type: string, id: string): Promise<void> {
        const r = await s.delete(type, id);
        if (!ok(r) && r.status !== 404 && r.status !== 410) throw new FHIRError(`delete ${type}/${id}`, r);
      },
      async patch<T extends Resource = Resource>(type: string, id: string, patch: unknown): Promise<T> {
        const r = await must(`patch ${type}/${id}`, s.patch<T>(type, id, patch, pref));
        return r.body ?? (await s.resources.read<T>(type, id));
      },
      /** Resources of the matches (search mode "match"), following next links. */
      async search<T extends Resource = Resource>(type: string, params?: SearchParams): Promise<T[]> {
        const out: T[] = [];
        let r = await must(`search ${type}`, s.search<T>(type, params));
        const seen = new Set<string>();
        for (let page = 1; ; page++) {
          if (r.body?.resourceType !== "Bundle" || r.body?.type !== "searchset") throw new Error(`search ${type}: page ${page} is not a searchset Bundle`);
          for (const e of r.body.entry ?? []) if (e.resource && (e.search?.mode ?? "match") === "match") out.push(e.resource);
          const next = (r.body.link ?? []).find(l => l.relation === "next")?.url;
          if (!next) return out;
          if (page >= 100 || seen.has(next)) throw new Error(`search ${type}: incomplete results (${page >= 100 ? "100 page limit" : "repeated next link"})`);
          seen.add(next);
          r = await must(`search ${type} (next page)`, s.request<Bundle<T>>("GET", next));
        }
      },
      async transaction(entries: Resource[] | Bundle): Promise<Bundle> {
        const bundle = Array.isArray(entries)
          ? { resourceType: "Bundle", type: "transaction", entry: entries.map(res => ({ resource: res, request: res.id ? { method: "PUT", url: `${res.resourceType}/${res.id}` } : { method: "POST", url: res.resourceType } })) }
          : entries;
        return requireBody("transaction", await must("transaction", s.transaction(bundle)));
      },
      async operation<T = unknown>(name: string, at?: { type?: string; id?: string; params?: unknown }): Promise<T | null> {
        return (await must(`operation ${name}`, s.operation<T>(name, at))).body;
      },
    };
  }
}

function locationId(r: FHIRResponse): string {
  const loc = r.headers.get("location") ?? r.headers.get("content-location") ?? "";
  return loc.replace(/\/_history\/.*$/, "").split("/").pop() ?? "";
}

function query(params?: SearchParams): string {
  if (!params) return "";
  if (params instanceof URLSearchParams) return params.toString();
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) for (const one of Array.isArray(v) ? v : [v]) q.append(k, String(one));
  return q.toString();
}

/** Own fields that can travel to the test processes as JSON (functions and objects with functions stay behind). */
export function carryFields(inst: object): Record<string, unknown> {
  const hasFn = (v: unknown): boolean => typeof v === "function" || (!!v && typeof v === "object" && Object.values(v).some(hasFn));
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(inst)) if (!hasFn(v)) out[k] = v;
  return JSON.parse(JSON.stringify(out));
}

/** Is this default export a FHIRServer subclass (not a legacy defineServer object)? */
export function isServerClass(x: unknown): x is new () => FHIRServer {
  return typeof x === "function" && typeof x.prototype?.fetch === "function";
}
