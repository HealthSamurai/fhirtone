import { defineServer, type Resource } from "fhirtone";
import { $ } from "bun";

const port = process.env.FHIRTONE_HAPI_PORT ?? "18090";

export default defineServer(({ dir, log, http }) => ({
  title: "HAPI FHIR JPA 8.8.0",
  fhirVersion: "4.0.1",

  async start() {
    log("docker compose up (hapi)…");
    const up = await $`docker compose -f ${dir}/docker-compose.yaml up -d`.quiet().nothrow();
    if (up.exitCode) throw new Error(`docker compose up: ${up.stderr.toString().trim().split("\n").pop()}`);
    const meta = `http://localhost:${port}/fhir/metadata`;
    for (let i = 0; i < 240; i++) {
      try { if ((await fetch(meta)).ok) break; } catch {}
      await Bun.sleep(1000);
    }
    return { baseUrl: `http://localhost:${port}/fhir` };
  },
  async stop() {
    await $`docker compose -f ${dir}/docker-compose.yaml down -v`.quiet();
  },

  admin: {
    // Throwaway container: wiping everything is allowed. Aidbox has no reset — tests needing it are "unsupported" there.
    async reset() {
      const r = await http().callPOST("/$expunge", { resourceType: "Parameters", parameter: [{ name: "expungeEverything", valueBoolean: true }] });
      if (r.status >= 300) throw new Error(`reset: ${r.status} ${r.body.slice(0, 300)}`);
    },
    async load(resources: Resource[]) {
      const r = await http().callPOST("/", {
        resourceType: "Bundle", type: "transaction",
        entry: resources.map(res => ({ resource: res, request: { method: "PUT", url: `${res.resourceType}/${res.id}` } })),
      });
      if (r.status >= 300) throw new Error(`load: ${r.status} ${r.body.slice(0, 300)}`);
    },
  },
}));
