import { defineServer, type Resource } from "fhirtone";
import { $ } from "bun";

const port = process.env.FHIRTONE_AIDBOX_PORT ?? "18080";

export default defineServer(({ dir, log, http }) => {
  const clientId = process.env.AIDBOX_CLIENT_ID ?? "root";
  const secret = process.env.AIDBOX_CLIENT_SECRET ?? "fhirtone-root";
  return {
    title: "Aidbox (edge)",
    fhirVersion: "4.0.1",
    headers: () => ({ authorization: "Basic " + Buffer.from(`${clientId}:${secret}`).toString("base64") }),

    // Only used when AIDBOX_URL is not set.
    async start() {
      if (!process.env.AIDBOX_LICENSE) throw new Error("AIDBOX_LICENSE is not set");
      log("docker compose up (aidbox + postgres)…");
      const up = await $`docker compose -f ${dir}/docker-compose.yaml up -d`.quiet().nothrow();
      if (up.exitCode) throw new Error(`docker compose up: ${up.stderr.toString().trim().split("\n").pop()}`);
      const health = `http://localhost:${port}/health`;
      for (let i = 0; i < 180; i++) {
        try { if ((await fetch(health)).ok) break; } catch {}
        await Bun.sleep(1000);
      }
      return { baseUrl: `http://localhost:${port}/fhir` };
    },
    async stop() {
      await $`docker compose -f ${dir}/docker-compose.yaml down -v`.quiet();
    },

    admin: {
      // Seeding through a transaction (PUT keeps the fixture ids). Not graded.
      async load(resources: Resource[]) {
        const r = await http().callPOST("/", {
          resourceType: "Bundle", type: "transaction",
          entry: resources.map(res => ({ resource: res, request: { method: "PUT", url: `${res.resourceType}/${res.id}` } })),
        });
        if (r.status >= 300) throw new Error(`load: ${r.status} ${r.body.slice(0, 300)}`);
      },
    },
  };
});
