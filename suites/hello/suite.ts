import { defineSuite } from "fhirtone";

export default defineSuite({
  title: "Hello",
  version: "1.0.0",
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
});
