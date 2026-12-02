import { ComposeServer, FHIRError, type StartOpts } from "fhirtone";

export default class Hapi extends ComposeServer {
  title = "HAPI FHIR JPA 8.8.0";
  base = process.env.HAPI_URL ?? "";

  async start(opts: StartOpts) {
    if (this.base) return;
    const port = process.env.FHIRTONE_HAPI_PORT ?? String(opts.port);
    await this.up(opts, `http://localhost:${port}/fhir`, {
      FHIRTONE_HAPI_PORT: port, FHIRTONE_HAPI_DB_PORT: process.env.FHIRTONE_HAPI_DB_PORT ?? String(opts.port + 1),
    });
  }

  async truncate(types?: string[]) {
    if (types || process.env.HAPI_URL) return super.truncate(types);
    const r = await this.operation("$expunge", { params: { resourceType: "Parameters", parameter: [{ name: "expungeEverything", valueBoolean: true }] } });
    if (!r.response.ok) throw new FHIRError("HAPI $expunge", r);
  }
}
