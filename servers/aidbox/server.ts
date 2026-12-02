import { FHIRServer, resolve, type StartOpts } from "fhirtone";
import { $ } from "bun";

// Aidbox under test.
// - Already running: AIDBOX_URL=http://localhost:18080/fhir (+ AIDBOX_CLIENT_ID / AIDBOX_CLIENT_SECRET).
// - Otherwise start() brings up Aidbox + Postgres with docker compose on the runner's ports; needs AIDBOX_LICENSE.
export default class Aidbox extends FHIRServer {
  title = "Aidbox (edge)";
  /** FHIR base, e.g. http://localhost:18080/fhir */
  base = process.env.AIDBOX_URL ?? "";
  clientId = process.env.AIDBOX_CLIENT_ID ?? "root";
  secret = process.env.AIDBOX_CLIENT_SECRET ?? "fhirtone-root";
  /** Compose project and folder — set by start(), needed by stop() and restart(). */
  project = "";
  dir = "";

  async start({ port, runId, dir, log }: StartOpts) {
    if (this.base) return; // AIDBOX_URL given: use it, start nothing
    if (!process.env.AIDBOX_LICENSE) throw new Error("AIDBOX_LICENSE is not set");
    Object.assign(this, { project: runId, dir, base: `http://localhost:${port}/fhir` });
    log(`docker compose up (aidbox :${port}, postgres :${port + 1})…`);
    const up = await this.compose("up", "-d").env({ ...process.env, FHIRTONE_AIDBOX_PORT: String(port), FHIRTONE_AIDBOX_DB_PORT: String(port + 1) }).quiet().nothrow();
    if (up.exitCode) throw new Error(`docker compose up: ${up.stderr.toString().trim().split("\n").pop()}`);
  }

  async stop() {
    if (this.project) await this.compose("down", "-v").quiet().nothrow();
  }

  async restart() {
    if (!this.project) throw new Error("restart: Aidbox was not started by fhirtone");
    await this.compose("restart", "aidbox").quiet();
  }

  fetch(input: RequestInfo | URL, init?: RequestInit) {
    const req = new Request(resolve(this.base, input), init);
    if (!req.headers.has("accept")) req.headers.set("accept", "application/fhir+json");
    if (!req.headers.has("content-type")) req.headers.set("content-type", "application/fhir+json");
    if (new URL(req.url).origin === new URL(this.base).origin && !req.headers.has("authorization"))
      req.headers.set("authorization", "Basic " + btoa(`${this.clientId}:${this.secret}`));
    return fetch(req);
  }

  /** Fast path: TRUNCATE the tables of the types (and their history) through Aidbox $sql. */
  async truncate(types?: string[]) {
    if (!types?.length) return super.truncate(types);
    const tables = types.flatMap(t => [t.toLowerCase(), `${t.toLowerCase()}_history`]).map(t => `"${t}"`).join(", ");
    const r = await this.fetch(new URL("../$sql", this.base + "/"), {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify([`TRUNCATE ${tables}`]),
    });
    if (!r.ok) throw new Error(`truncate ${types.join(",")}: ${r.status} ${(await r.text()).slice(0, 300)}`);
  }

  private compose(...args: string[]) {
    return $`docker compose -p ${this.project} -f ${this.dir}/docker-compose.yaml ${args}`;
  }
}
