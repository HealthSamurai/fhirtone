import type { TestSuite } from "fhirtone";

export default {
  title: "Hello",
  config: { json: true },              // fetch parses JSON answers into r.body
  tests: {
    metadata: {
      title: "server returns a CapabilityStatement",
      test: async ctx => {
        const r = await ctx.server.fetch("metadata");
        ctx.match(r, {
          status: 200,
          headers: { "content-type": /fhir\+json/ },
          body: { resourceType: "CapabilityStatement" },
        });
      },
    },
  },
} satisfies TestSuite;
