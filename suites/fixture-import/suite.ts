import { defineSuite } from "fhirtone";

export default defineSuite({
  title: "Import linked R4 resources with stable ids",
  version: "1.0.0",
  fixtures: { linked: { import: ["data.ndjson"] } },
  tests: {
    organization: {
      title: "Organization is readable by its imported id",
      fixtures: ["linked"], readOnly: true,
      test: async ctx => ctx.match(await ctx.server.read("Organization", "fhirtone-import-owner"), {
        status: 200, body: { id: "fhirtone-import-owner", name: "FHIRtone import smoke test" },
      }),
    },
    patient: {
      title: "Patient retains the reference to the imported organization",
      fixtures: ["linked"], readOnly: true,
      test: async ctx => ctx.match(await ctx.server.read("Patient", "fhirtone-import-smoke"), {
        status: 200, body: { id: "fhirtone-import-smoke", managingOrganization: { reference: "Organization/fhirtone-import-owner" } },
      }),
    },
  },
});
