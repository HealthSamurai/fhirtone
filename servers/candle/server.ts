import { defineServer } from "fhirtone";
import { $ } from "bun";

// fhir-candle: an in-memory FHIR test server from HL7 (https://github.com/FHIR/fhir-candle).
// Serves R4 at /fhir/r4 when started with `--r4 r4`. Ported from fhir262 impl/fhir-candle.
const port = process.env.FHIRTONE_CANDLE_PORT ?? "18100";

export default defineServer(({ dir, log }) => ({
  title: "fhir-candle (latest)",
  fhirVersion: "4.0.1",

  // Only used when CANDLE_URL is not set.
  async start() {
    log("docker compose up (fhir-candle)…");
    const up = await $`docker compose -f ${dir}/docker-compose.yaml up -d`.quiet().nothrow();
    if (up.exitCode) throw new Error(`docker compose up: ${up.stderr.toString().trim().split("\n").pop()}`);
    const base = `http://localhost:${port}/fhir/r4`;
    for (let i = 0; i < 120; i++) {
      try { if ((await fetch(`${base}/metadata`)).ok) break; } catch {}
      await Bun.sleep(1000);
    }
    return { baseUrl: base };
  },
  async stop() {
    await $`docker compose -f ${dir}/docker-compose.yaml down -v`.quiet();
  },
}));
