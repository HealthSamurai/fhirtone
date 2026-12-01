import type { SofAdmin } from "../../sql-on-fhir/admin";
import { defineModuleAdmin } from "fhirtone";

// sof-js serves ViewDefinition/Library read-only, so they are put into its definitions dir.
export default defineModuleAdmin<SofAdmin>(({ dataDir }) => ({
  async storeDefinition(res) { await Bun.write(`${dataDir}/definitions/${res.resourceType}-${res.id}.json`, JSON.stringify(res)); },
  async dataset(name) { if (name !== "synthea-100") throw new Error(`unknown dataset ${name}`); /* copy bundled synthea */ },
}));
