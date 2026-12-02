import { FHIRServer, resolve, type Resource, type StartOpts } from "fhirtone";
import { Database } from "bun:sqlite";
import { existsSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";
import { $, type Subprocess } from "bun";

// sof-js — the reference implementation of SQL on FHIR (https://github.com/FHIR/sql-on-fhir.js), $sql-run / $sql-export.
// - Already running: SOFJS_URL=http://localhost:3000
// - Otherwise start() runs `bun src/server.js` from SOFJS_DIR (default ~/sql-on-fhir.js/sof-js, after `bun install`)
//   on the runner's port, with its own copy of the SQLite database (a copy-on-write clone of SOFJS_DIR/db.sqlite when
//   there is one; otherwise sof-js downloads ~100 Synthea patients on first start).
export default class SofJs extends FHIRServer {
  title = "sof-js (SQL on FHIR reference)";
  base = process.env.SOFJS_URL ?? "";
  srcDir = process.env.SOFJS_DIR ?? join(homedir(), "sql-on-fhir.js/sof-js");
  /** Its SQLite file: set by start(), or SOFJS_DB for a running instance. import() writes here. */
  db = process.env.SOFJS_DB ?? "";
  /** Set by start(): the work folder (database copy, export files), removed by stop(). */
  work = "";
  pid = 0;
  private proc?: Subprocess;

  async start({ port, runId, log }: StartOpts) {
    if (this.base) return;
    if (!existsSync(join(this.srcDir, "src/server.js"))) throw new Error(`sof-js not found in ${this.srcDir} (set SOFJS_DIR)`);
    this.work = join("/tmp", `fhirtone-${runId}`);
    mkdirSync(this.work, { recursive: true });
    const db = this.db = join(this.work, "db.sqlite");
    const seed = join(this.srcDir, "db.sqlite");
    if (existsSync(seed)) await $`cp -c ${seed} ${db} || cp ${seed} ${db}`.quiet().nothrow();
    log(`bun src/server.js on :${port} (db ${existsSync(seed) ? "copied from " + seed : "will be downloaded"})`);
    this.proc = Bun.spawn(["bun", "src/server.js"], {
      cwd: this.srcDir,
      env: { ...process.env, PORT: String(port), DB_PATH: db, EXPORT_DIR: join(this.work, "export") },
      stdout: Bun.file(join(this.work, "server.log")), stderr: Bun.file(join(this.work, "server.log")),
    });
    this.pid = this.proc.pid;
    this.base = `http://localhost:${port}`;
  }

  async stop() {
    if (!this.work) return;
    if (this.pid) try { process.kill(this.pid); } catch {}
    await Bun.sleep(200);
    rmSync(this.work, { recursive: true, force: true });
  }

  /** Up = metadata answers and the Synthea data is loaded (a ViewDefinition over Patient returns rows). */
  async ready(opts: { timeoutMs?: number } = {}) {
    await super.ready(opts);
    const until = Date.now() + (opts.timeoutMs ?? 300_000);
    while (Date.now() < until) {
      // FHIR JSON negotiates a Binary wrapper; readiness needs the underlying JSON rows.
      const r = await this.fetch("$sql-run?subjectReference=ViewDefinition/patient_demographics&_format=json&_limit=1", { headers: { accept: "application/json" } }).catch(() => null);
      const rows: unknown = r?.ok ? await r.json() : null;
      if (Array.isArray(rows) && rows.length) return;
      await Bun.sleep(1000);
    }
    throw new Error("sof-js: no Patient data after start");
  }

  /** Replace the HTTP transaction with a SQLite transaction. The common importer validates ids and tracks commits. */
  protected async putAll(resources: Resource[]) {
    if (!this.db) throw new Error("sof-js import: no database (started outside fhirtone without SOFJS_DB)");
    const sql = new Database(this.db);
    try {
      sql.exec("PRAGMA busy_timeout = 5000");
      sql.transaction(() => {
        for (const r of resources) {
          const table = tableName(r.resourceType);
          sql.exec(`CREATE TABLE IF NOT EXISTS ${table} (id text PRIMARY KEY, resource JSON)`);
          sql.query(`INSERT OR REPLACE INTO ${table} (id, resource) VALUES (?, ?)`).run(r.id!, JSON.stringify(r));
        }
      })();
    } finally { sql.close(); }
  }

  async cleanupResource(type: string, id: string) {
    const sql = new Database(this.db, { readwrite: true });
    try {
      sql.exec("PRAGMA busy_timeout = 5000");
      sql.query(`DELETE FROM ${tableName(type)} WHERE id = ?`).run(id);
    } finally { sql.close(); }
  }

  /** fhir262 SQL-on-FHIR client: preserve 303s and opaque absolute result/output URLs. */
  readonly sof = {
    request: async (method: string, url: string, opts: { headers?: Record<string, string>; body?: unknown } = {}) => {
      const body = opts.body == null ? undefined : typeof opts.body === "string" ? opts.body : JSON.stringify(opts.body);
      const headers = new Headers(opts.headers);
      if (body !== undefined && !headers.has("content-type")) headers.set("content-type", "application/fhir+json");
      const r = await this.fetch(url, { method, headers, body, redirect: "manual" });
      const text = await r.text();
      let parsed: unknown = text || null;
      if (text && /json/i.test(r.headers.get("content-type") ?? "")) {
        try { parsed = JSON.parse(text); } catch { /* malformed JSON stays available as text */ }
      }
      return { status: r.status, headers: Object.fromEntries(r.headers), body: parsed, text };
    },
  };

  fetch(input: RequestInfo | URL, init?: RequestInit) {
    const req = new Request(resolve(this.base, input), init);
    if (!req.headers.has("accept")) req.headers.set("accept", "application/fhir+json");
    if (!req.headers.has("content-type")) req.headers.set("content-type", "application/fhir+json");
    return fetch(req);
  }
}

function tableName(type: string) {
  if (!/^[A-Z][A-Za-z0-9]*$/.test(type)) throw new Error(`invalid resource type: ${type}`);
  return `"${type.toLowerCase()}"`;
}
