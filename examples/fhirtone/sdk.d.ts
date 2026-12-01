// Types of the "fhirtone" SDK as seen by test and server authors. Sketch only.

/** Raw HTTP answer. No redirects, no retries: tests see exactly what the server sent. */
export interface Res {
  status: number;
  headers: Headers;
  text(): Promise<string>;
  json<T = any>(): Promise<T>;
}
export interface CallOpts { headers?: Record<string, string>; query?: Record<string, string | string[]> }

/** What every test gets as `server`. REST calls go straight to the base URL. */
export interface Server {
  name: string;                       // "aidbox"
  fhirVersion: string;                // the variant this cell runs, e.g. "4.0.1"
  caps: Capabilities;                 // from GET /metadata
  callGET(path: string, opts?: CallOpts): Promise<Res>;
  callPOST(path: string, body?: unknown, opts?: CallOpts): Promise<Res>;
  callPUT(path: string, body: unknown, opts?: CallOpts): Promise<Res>;
  callDELETE(path: string, opts?: CallOpts): Promise<Res>;
  /** Follow an absolute URL the server gave us (Content-Location, manifest output). Same-origin only gets the token. */
  callURL(url: string, opts?: CallOpts & { method?: string }): Promise<Res>;
  /** Admin actions the test declared in `needs`. Only those are present. */
  admin: AdminForTest;
}

/** Things the spec does not standardise. Every method is optional for a server. */
export interface ServerAdmin {
  // called by the RUNNER, never by tests
  start?(o: { fhirVersion: string }): Promise<{ baseUrl: string; stop(): Promise<void> }>;
  tenant?(runId: string): Promise<{ baseUrl: string; release(): Promise<void> }>;
  reset?(): Promise<void>;            // only on a server marked disposable
  // called by tests (declared in needs)
  load?(resources: Resource[]): Promise<void>;
  installPackage?(pkg: { name: string; version: string }): Promise<void>;
}
export type AdminForTest = Pick<ServerAdmin, "load" | "installPackage"> & Record<string, any>;

export interface ServerDef {
  /** Base URL and token come from env by convention: <NAME>_URL, <NAME>_TOKEN. */
  fhirVersions?: string[];
  disposable?: boolean;               // reset() is allowed
  admin: ServerAdmin & { http?: "admin" };  // admin uses <NAME>_ADMIN_URL/_ADMIN_TOKEN if set
}
export function defineServer(def: ServerDef | ((env: AdminEnv) => ServerDef)): ServerDef;
export interface AdminEnv { http: Server /* admin client, separate creds */; runId: string; log(m: string): void }

export interface TestOpts {
  anchors?: string[];                 // ["exp-6"] → spec statement keys
  needs?: string[];                   // "load", "sof.storeDefinition", "op:sql-run", "search:Patient.name"
  isolation?: "clean" | "shared";     // clean ⇒ runner gives a tenant or resets; else unsupported
  fhirVersions?: string[];            // variants this test applies to
  timeoutMs?: number;
}
export interface Ctx { server: Server; data: any; check: Check }
export type Check = (label: string, ok: boolean, details?: unknown) => void;
export function test(title: string, opts: TestOpts, fn: (c: Ctx) => Promise<void>): void;
export function test(title: string, fn: (c: Ctx) => Promise<void>): void;
export function describe(title: string, opts: TestOpts, body: () => void): void;
export function describe(title: string, body: () => void): void;
/** Runs once per (describe, server) before its tests; return value becomes ctx.data. */
export function setup<T>(fn: (c: { server: Server }) => Promise<T>): void;
export { expect } from "bun:test";

export interface Capabilities {
  operations: Set<string>;            // "sql-run", "sql-export"
  searchParams: Map<string, Set<string>>; // "Patient" → {"name","birthdate",...}
  interactions: Map<string, Set<string>>;
  formats: Set<string>;
}
type Resource = { resourceType: string; id?: string; [k: string]: unknown };
