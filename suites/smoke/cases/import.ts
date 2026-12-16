// A fixture imports data/import.ndjson: the server keeps the ids and the references between them.
//   Organization fhirtone-import-owner "FHIRtone import smoke test"
//   Patient fhirtone-import-smoke → managingOrganization Organization/fhirtone-import-owner
import { suite } from "../suite";

export default suite.defineCase({
  title: "Import keeps ids and references",
  spec: "https://hl7.org/fhir/R4/http.html#read",
  quote: "The returned resource SHALL have an id element with a value that is the [id].",
  fixtures: { linked: { import: ["data/import.ndjson"] } },
  tests: {
    // ---- 3.1.0.2 read
    organization: {
      title: "Organization is readable by its imported id",
      spec: "https://hl7.org/fhir/R4/http.html#read",
      quote: "The returned resource SHALL have an id element with a value that is the [id].",
      fixtures: ["linked"], readOnly: true,
      test: async ctx => {
        const r = await ctx.fns.get("Organization/fhirtone-import-owner");
        ctx.match(r, { status: 200, body: { id: "fhirtone-import-owner", name: "FHIRtone import smoke test" } });
      },
    },
    patient: {
      title: "Patient retains the reference to the imported organization",
      spec: "https://hl7.org/fhir/R4/http.html#read",
      quote: "The read interaction accesses the current contents of a resource.",
      fixtures: ["linked"], readOnly: true,
      test: async ctx => {
        const r = await ctx.fns.get("Patient/fhirtone-import-smoke");
        ctx.match(r, { status: 200, body: { id: "fhirtone-import-smoke", managingOrganization: { reference: "Organization/fhirtone-import-owner" } } });
      },
    },
  },
});
