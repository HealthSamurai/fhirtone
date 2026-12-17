// SQL on FHIR v2 — CapabilityStatement for the SQL on FHIR API (operations-capability.html): both data operations are
// declared at system level, and partial support is declared through the server's own OperationDefinition.
//
// Each test is written out: the request as it goes over the wire (GET [base]/metadata as FHIR JSON) and the expected
// answer in one ctx.match. ctx.fns.get parses the body by its Content-Type.
import { suite } from "../suite";

export default suite.defineCase({
  title: "CapabilityStatement",
  spec: "operations-capability.html",
  quote:
    "The server SHALL support the CapabilityStatement resource to allow clients to discover supported operations.",

  tests: {
    // ---------------------------------------------------------------- the data operations at system level
    "cap-run": {
      title: "[cap-2] CapabilityStatement declares $sql-run at system level",
      spec: "operations-capability.html",
      quote: [
        "The CapabilityStatement.rest.operation array SHALL contain:",
        "Both data operations are invoked at the system level, so they are declared in CapabilityStatement.rest.operation rather than under a resource type.",
      ],
      // a server offering neither data operation does not implement this API at all: unsupported, not failed
      features: ["op:sql-run or op:sql-export"],
      readOnly: true,
      test: async ctx => {
        const r = await ctx.fns.get({
          path: "metadata",
          headers: { accept: "application/fhir+json" },
        });
        ctx.match(r, {
          status: 200,
          body: {
            rest: ctx.is.contains({
              operation: ctx.is.contains({ name: /^\$?sql-run$/, definition: ctx.is.String }),
            }),
          },
        });
      },
    },
    "cap-export": {
      title: "[cap-2] CapabilityStatement declares $sql-export at system level",
      spec: "operations-capability.html",
      quote: [
        "The CapabilityStatement.rest.operation array SHALL contain:",
        "Both data operations are invoked at the system level, so they are declared in CapabilityStatement.rest.operation rather than under a resource type.",
      ],
      features: ["op:sql-run or op:sql-export"],
      readOnly: true,
      test: async ctx => {
        const r = await ctx.fns.get({
          path: "metadata",
          headers: { accept: "application/fhir+json" },
        });
        ctx.match(r, {
          status: 200,
          body: {
            rest: ctx.is.contains({ operation: ctx.is.contains({ name: /^\$?sql-export$/ }) }),
          },
        });
      },
    },

    // ---------------------------------------------------------------- declaring partial operation support
    "cap-definition": {
      title:
        "[cap-4] [cap-5] $sql-run definition is the guide's, or the server's own with base = the guide's",
      spec: "operations-capability.html#partial-operation-support",
      quote: [
        "Which subset it does support SHALL be discoverable from its CapabilityStatement, using the mechanism base FHIR already defines for CapabilityStatement.rest.operation.definition:",
        "A server supporting only a subset SHALL publish its own OperationDefinition whose base is the canonical URL of the one this guide publishes, declaring only the parameters it supports, and SHALL point CapabilityStatement.rest.operation.definition at its own definition rather than at this guide's.",
      ],
      features: ["op:sql-run"],
      readOnly: true,
      test: async ctx => {
        const cs = await ctx.fns.get({
          path: "metadata",
          headers: { accept: "application/fhir+json" },
        });
        ctx.match(cs, { status: 200 });
        // the definition the $sql-run entry cites, without a |version
        const op = ctx.fns
          .rows(ctx.fns.object(cs.body).rest)
          .flatMap(r => ctx.fns.rows(r.operation ?? []))
          .find(o => typeof o.name === "string" && /^\$?sql-run$/.test(o.name));
        const definition = ctx.fns.string(op?.definition).split("|")[0];
        if (definition === "http://hl7.org/fhir/uv/sql-on-fhir/OperationDefinition/SQLRun") return; // the guide's own: full support
        const r = await ctx.fns.get({
          path: "OperationDefinition",
          query: { url: definition },
          headers: { accept: "application/fhir+json" },
        });
        ctx.match(r, {
          status: 200,
          body: {
            entry: ctx.is.contains({
              resource: {
                base: /^http:\/\/hl7\.org\/fhir\/uv\/sql-on-fhir\/OperationDefinition\/SQLRun/,
              },
            }),
          },
        });
      },
    },
  },
});
