import type { TestSuite } from "fhirtone";

export default {
  title: "Hello",
  config: { json: true },              // fetch parses JSON answers into r.body
  data: { expectedType: "CapabilityStatement" },   // plain data for tests: ctx.data
  tests: {
    metadata: {
      title: "server returns a CapabilityStatement",
      readOnly: true,                  // no side effects: the runner checks it
      test: async ctx => {
        const r = await ctx.server.fetch("metadata");
        ctx.match(r, {
          status: 200,
          headers: { "content-type": /fhir\+json/ },
          body: { resourceType: ctx.data.expectedType },
        });
      },
    },
  },
} satisfies TestSuite;
