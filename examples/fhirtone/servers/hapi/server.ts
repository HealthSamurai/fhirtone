// HAPI FHIR JPA: REST is HAPI_URL. No tenants here; it is a throwaway container, so reset is allowed.
import { defineServer } from "fhirtone";

export default defineServer(({ http }) => ({
  fhirVersions: ["4.0.1"],
  disposable: true,
  admin: {
    async reset() {
      // HAPI $expunge everything (needs expunge enabled in the container config)
      await http.callPOST("/$expunge", { resourceType: "Parameters",
        parameter: [{ name: "expungeEverything", valueBoolean: true }] });
    },
    async load(resources) {
      await http.callPOST("/", { resourceType: "Bundle", type: "batch",
        entry: resources.map(r => ({ resource: r, request: { method: "PUT", url: `${r.resourceType}/${r.id}` } })) });
    },
    // no installPackage, no sql-on-fhir.ts ⇒ tests needing them are "unsupported: admin.installPackage"
  },
}));
