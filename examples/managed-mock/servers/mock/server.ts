// Synthetic managed adapter for checking the start/fixture/cleanup/stop path offline (docs/server.md).
// Not a FHIR server: an in-process Bun.serve with just enough for fhir-r4#crud/read.
//   MOCK_MODE=ok       metadata advertises Patient.read, read returns the stored Patient → pass
//   MOCK_MODE=fail500  metadata advertises Patient.read, GET /Patient/<id> → 500        → fail
//   MOCK_MODE=noread   metadata has no Patient.read                                    → unsupported
// On stop it prints created/deleted counts; the port is closed after it.
import { FHIRServer, resolve, type StartOpts } from "fhirtone";

export default class Mock extends FHIRServer {
  title = "Synthetic mock (managed)";
  base = "";
  private srv?: ReturnType<typeof Bun.serve>;
  private store = new Map<string, any>();
  created = 0; deleted = 0;

  async start(opts: StartOpts) {
    const mode = process.env.MOCK_MODE ?? "ok";
    const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
      new Response(JSON.stringify(body), { status, headers: { "content-type": "application/fhir+json", ...headers } });
    this.srv = Bun.serve({
      port: opts.port, hostname: "127.0.0.1",
      fetch: async req => {
        const [, type, id] = new URL(req.url).pathname.split("/");
        if (type === "metadata") return json(200, {
          resourceType: "CapabilityStatement", status: "active", kind: "instance", fhirVersion: "4.0.1",
          software: { name: "mock", version: mode }, format: ["json"],
          rest: [{ mode: "server", resource: [{ type: "Patient",
            interaction: (mode === "noread" ? ["create", "delete"] : ["create", "read", "search-type", "delete"]).map(code => ({ code })), searchParam: [{ name: "_id", type: "token" }] }] }],
        });
        if (type !== "Patient") return json(404, { resourceType: "OperationOutcome" });
        if (req.method === "POST") {
          const pt = { ...(await req.json()), id: crypto.randomUUID(), meta: { versionId: "1" } };
          this.store.set(pt.id, pt); this.created++;
          return json(201, pt, { etag: 'W/"1"', location: `Patient/${pt.id}/_history/1` });
        }
        if (req.method === "DELETE") { if (this.store.delete(id)) this.deleted++; return new Response(null, { status: 204 }); }
        if (req.method === "GET" && !id) return json(200, { resourceType: "Bundle", type: "searchset", total: this.store.size,
          entry: [...this.store.values()].map(resource => ({ resource, search: { mode: "match" } })) });
        if (req.method === "GET" && id) {
          if (mode === "fail500") return json(500, { resourceType: "OperationOutcome", issue: [{ severity: "error", code: "exception" }] });
          const pt = this.store.get(id);
          return pt ? json(200, pt, { etag: 'W/"1"' }) : json(404, { resourceType: "OperationOutcome" });
        }
        return json(405, { resourceType: "OperationOutcome" });
      },
    });
    this.base = `http://127.0.0.1:${opts.port}`;
    opts.log(`mock (${mode}) on ${this.base}`);
  }

  async stop() {
    this.srv?.stop(true);
    console.error(`mock: created=${this.created} deleted=${this.deleted} left=${this.store.size} port=${this.base}`);
  }

  fetch(input: RequestInfo | URL, init?: RequestInit) { return fetch(resolve(this.base, input), init); }
}
