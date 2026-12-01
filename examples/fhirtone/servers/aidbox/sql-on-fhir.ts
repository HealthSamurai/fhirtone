// Module-specific admin for SQL on FHIR on Aidbox. Implements fhirtone/sql-on-fhir/admin.ts.
import type { SofAdmin } from "../../sql-on-fhir/admin";
import { defineModuleAdmin } from "fhirtone";

export default defineModuleAdmin<SofAdmin>(({ http }) => ({
  // Aidbox stores ViewDefinitions as ordinary resources
  async storeDefinition(res) { await http.callPUT(`/${res.resourceType}/${res.id}`, res); },
}));
