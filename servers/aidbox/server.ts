import { FHIRError, FHIRServer, resolve, type Resource, type StartOpts } from "fhirtone";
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

  /** A Subscriptions Backport topic that fires on writes of `resource`: the backport package, an AidboxSubscriptionTopic
   *  and an AidboxTopicDestination of kind fhir-native-topic-based-subscription that publishes it under a FHIR
   *  SubscriptionTopic URL (docs: tutorials/subscriptions-tutorials/fhir-subscription-r4-backport). */
  async subscriptionTopic({ resource }: { resource: string }): Promise<string> {
    const pkg = await this.request("POST", "$fhir-package-install", { resourceType: "Parameters", parameter: [{ name: "package", valueString: "hl7.fhir.uv.subscriptions-backport.r4@1.1.0" }] });
    if (pkg.status !== 200) throw new FHIRError("install hl7.fhir.uv.subscriptions-backport.r4", pkg);
    const key = `${resource}-${crypto.randomUUID()}`;
    const internal = `http://fhirtone.test/AidboxSubscriptionTopic/${key}`, url = `http://fhirtone.test/SubscriptionTopic/${key}`;
    const topic = await this.create({ resourceType: "AidboxSubscriptionTopic", url: internal, status: "active", trigger: [{ resource }] });
    if (topic.status !== 201) throw new FHIRError("create AidboxSubscriptionTopic", topic);
    const dest = await this.create({
      resourceType: "AidboxTopicDestination",
      meta: { profile: ["http://health-samurai.io/fhir/core/StructureDefinition/aidboxtopicdestination-fhirNativeTopicBasedSubscriptionProfile"] },
      kind: "fhir-native-topic-based-subscription", topic: internal, status: "active", content: "full-resource",
      parameter: [
        { name: "subscription-specification-version", valueString: "R4-backported" },
        { name: "fhir-topic", valueCanonical: url },
        { name: "number-of-deliverer", valueUnsignedInt: 2 },
        { name: "keep-events-for-period", valueUnsignedInt: 3600 },
      ],
    });
    if (dest.status !== 201) throw new FHIRError("create AidboxTopicDestination", dest);
    return url;
  }

  /** SQL on FHIR engine tests: Aidbox has no $sql-run yet, only the pre-ballot ViewDefinition/$run
   *  (viewResource + resource + _format), which runs a ViewDefinition over inline resources. */
  async viewRun({ view, resources, format }: { view: Resource; resources: Resource[]; format: "json" | "ndjson" | "csv" }) {
    const accept = { json: "application/json", ndjson: "application/x-ndjson", csv: "text/csv" }[format];
    return this.fetch("ViewDefinition/$run", {
      method: "POST", headers: { "content-type": "application/fhir+json", accept },
      body: JSON.stringify({ resourceType: "Parameters", parameter: [
        { name: "viewResource", resource: view },
        ...resources.map(resource => ({ name: "resource", resource })),
        { name: "_format", valueCode: format },
      ] }),
    });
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
