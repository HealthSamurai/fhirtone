// Aidbox: REST is AIDBOX_URL (+ AIDBOX_TOKEN). Admin uses AIDBOX_ADMIN_URL/_ADMIN_TOKEN if set.
import { defineServer } from "fhirtone";

export default defineServer(({ http, runId }) => ({
  fhirVersions: ["4.0.1", "5.0.0"],
  admin: {
    // isolation: each run gets its own tenant (Aidbox multibox / org-based)
    async tenant(id) {
      await http.callPOST("/admin/tenant", { id: `ft-${id}` });
      return {
        baseUrl: `${process.env.AIDBOX_URL}/tenant/ft-${id}/fhir`,
        release: async () => { await http.callDELETE(`/admin/tenant/ft-${id}`); },
      };
    },
    // batch load through a transaction Bundle (not graded — just seeding)
    async load(resources) {
      const r = await http.callPOST("/", {
        resourceType: "Bundle", type: "transaction",
        entry: resources.map(r => ({ resource: r, request: { method: "PUT", url: `${r.resourceType}/${r.id}` } })),
      });
      if (r.status >= 300) throw new Error(`load failed: ${r.status} ${await r.text()}`);
    },
    async installPackage({ name, version }) {
      await http.callPOST("/$fhir-package-install", { resourceType: "Parameters",
        parameter: [{ name: "package", valueString: `${name}@${version}` }] });
    },
  },
}));
