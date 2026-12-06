// SQL on FHIR v2 — CapabilityStatement for the SQL on FHIR API (operations-capability.html): both data operations are
// declared at system level, and partial support is declared through the server's own OperationDefinition.
import { defineCase } from "fhirtone";
import { object, rows, string } from "../json";

export default defineCase({
  title: "CapabilityStatement",
  spec: "operations-capability.html",

  tests: {
    "cap-run": {
      title: "[cap-2] CapabilityStatement declares $sql-run at system level",
      // a server offering neither data operation does not implement this API at all: unsupported, not failed
      features: ["op:sql-run or op:sql-export"],
      readOnly: true,
      test: async ctx => {
        const r = await ctx.server.capabilities();
        ctx.match(r, { status: 200, body: { rest: ctx.is.contains({ operation: ctx.is.contains({ name: /^\$?sql-run$/, definition: ctx.is.String }) }) } });
      },
    },
    "cap-export": {
      title: "[cap-2] CapabilityStatement declares $sql-export at system level",
      features: ["op:sql-run or op:sql-export"],
      readOnly: true,
      test: async ctx => {
        const r = await ctx.server.capabilities();
        ctx.match(r, { status: 200, body: { rest: ctx.is.contains({ operation: ctx.is.contains({ name: /^\$?sql-export$/ }) }) } });
      },
    },
    "cap-definition": {
      title: "[cap-4] [cap-5] $sql-run definition is the guide's, or the server's own with base = the guide's",
      features: ["op:sql-run"],
      readOnly: true,
      test: async ctx => {
        const cs = object(ctx.ok(await ctx.server.capabilities()));
        const op = rows(cs.rest).flatMap(r => rows(r.operation ?? [])).find(o => typeof o.name === "string" && /^\$?sql-run$/.test(o.name));
        const definition = string(op?.definition).split("|")[0];
        const guide = "http://hl7.org/fhir/uv/sql-on-fhir/OperationDefinition/SQLRun";
        if (definition === guide) return;
        const r = await ctx.server.search("OperationDefinition", { url: definition });
        ctx.match(r, { status: 200, body: { entry: ctx.is.contains({ resource: { base: new RegExp(`^${guide}`) } }) } });
      },
    },
  },
});
