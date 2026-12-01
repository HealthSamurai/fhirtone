// sof-js reference implementation, started in-process. No URL in env: start() gives a loopback base URL.
import { defineServer } from "fhirtone";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export default defineServer(() => {
  let dataDir = "";
  return {
    fhirVersions: ["4.0.1", "5.0.0"],
    disposable: true,
    admin: {
      async start() {
        const { startServer } = await import("sql-on-fhir-js/sof-js/src/server.js"); // via sources
        dataDir = mkdtempSync(join(tmpdir(), "ft-sofjs-"));
        const srv = await startServer({ port: 0, dataDir });
        return { baseUrl: `http://127.0.0.1:${srv.address().port}`,
                 stop: async () => { srv.close(); rmSync(dataDir, { recursive: true, force: true }); } };
      },
      async load(resources) {
        // sof-js reads NDJSON from its data dir: write files, then POST its reload hook
        await Bun.write(join(dataDir, "data.ndjson"), resources.map(r => JSON.stringify(r)).join("\n"));
      },
    },
  };
});
