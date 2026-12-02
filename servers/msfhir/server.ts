import { defineServer } from "fhirtone";
import { $ } from "bun";

// Microsoft FHIR Server for Azure (open source, SQL Server backend). Resources live at the root, not /fhir.
// Ported from fhir262 impl/msfhir.
const port = process.env.FHIRTONE_MSFHIR_PORT ?? "18110";

export default defineServer(({ dir, log }) => ({
  title: "Microsoft FHIR Server (R4, SQL Server)",
  fhirVersion: "4.0.1",

  // Only used when MSFHIR_URL is not set. SQL Server schema setup takes a few minutes on first start.
  async start() {
    log("docker compose up (msfhir + sql server)…");
    const up = await $`docker compose -f ${dir}/docker-compose.yaml up -d`.quiet().nothrow();
    if (up.exitCode) throw new Error(`docker compose up: ${up.stderr.toString().trim().split("\n").pop()}`);
    const base = `http://localhost:${port}`;
    for (let i = 0; i < 400; i++) {
      try { if ((await fetch(`${base}/health/check`)).ok) break; } catch {}
      await Bun.sleep(1000);
    }
    return { baseUrl: base };
  },
  async stop() {
    await $`docker compose -f ${dir}/docker-compose.yaml down -v`.quiet();
  },
}));
