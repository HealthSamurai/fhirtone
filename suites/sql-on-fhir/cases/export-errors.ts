// SQL on FHIR v2 — $sql-export rejected requests (OperationDefinition-SQLExport.html#rejected-requests): every
// invalid request is rejected synchronously at kick-off with a 4xx and an OperationOutcome whose issue code and
// expression the table gives; rejection is never deferred to the status URL. Ported in part from sql-on-fhir.js
// sof-js/tests/server/sqlExport.test.js (John Grimes, MIT).
//
// Data: data/sof.ndjson — patients, observations, groups, ViewDefinitions and SQLQuery Libraries, all ids "ftsof-".
import { suite } from "../suite";
import { U, VD, sqlQuery } from "../lib";

export default suite.defineCase({
  title: "$sql-export: rejected requests",
  spec: "OperationDefinition-SQLExport.html#rejected-requests",

  fixtures: {
    data: { title: "ftsof-* patients, observations, groups, views, libraries", import: ["data/sof.ndjson"] },
  },

  tests: {
    // ---------------------------------------------------------------- the request itself
    "export-get": {
      title: "GET on $sql-export is 400 required (it creates a job)",
      spec: "OperationDefinition-SQLExport.html#http-methods",
      features: ["op:sql-export"], readOnly: true,
      test: async ctx => {
        const r = await ctx.server.fetch(`$sql-export?subjectReference=${VD}`, { headers: { prefer: "respond-async" } });
        ctx.match(ctx.fns.reply({ status: r.status, text: await r.text() }), { status: 400, body: { resourceType: "OperationOutcome", issue: ctx.is.contains({ code: "required" }) } });
      },
    },
    "export-no-prefer": {
      title: "missing Prefer: respond-async is 400 required",
      features: ["op:sql-export"], fixtures: ["data"],
      test: async ctx => {
        const r = await ctx.fns.kickOff([ctx.fns.subject("x", VD)], { prefer: "" });
        ctx.match(ctx.fns.reply(r), { status: 400, body: { resourceType: "OperationOutcome", issue: ctx.is.contains({ code: "required" }) } });
      },
    },

    // ---------------------------------------------------------------- subjects
    "export-no-subject": {
      title: "no subject is 400 required naming subject",
      features: ["op:sql-export"],
      test: async ctx => {
        const r = await ctx.fns.kickOff([{ name: "_format", valueCode: "csv" }]);
        ctx.match(ctx.fns.reply(r), { status: 400, body: { resourceType: "OperationOutcome", issue: ctx.is.contains({ code: "required", expression: ctx.is.contains(/^subject\b/) }) } });
      },
    },
    "export-subject-two-forms": {
      title: "[exp-4] a subject repetition with two naming forms is 400 invalid naming subject",
      spec: "OperationDefinition-SQLExport.html#subject-clarification",
      features: ["op:sql-export"], fixtures: ["data"],
      test: async ctx => {
        const r = await ctx.fns.kickOff([{
          name: "subject",
          part: [
            { name: "subjectCanonical", valueCanonical: `${U}/ViewDefinition/ftsof-patients` },
            { name: "subjectReference", valueReference: { reference: "ViewDefinition/ftsof-obs" } },
          ],
        }]);
        ctx.match(ctx.fns.reply(r), { status: 400, body: { resourceType: "OperationOutcome", issue: ctx.is.contains({ code: "invalid", expression: ctx.is.contains(/^subject\b/) }) } });
      },
    },
    "export-subject-no-form": {
      title: "[exp-4] a subject repetition with a name but no naming form is 400 invalid naming subject",
      spec: "OperationDefinition-SQLExport.html#subject-clarification",
      features: ["op:sql-export"],
      test: async ctx => {
        const r = await ctx.fns.kickOff([{ name: "subject", part: [{ name: "name", valueString: "only-a-name" }] }]);
        ctx.match(ctx.fns.reply(r), { status: 400, body: { resourceType: "OperationOutcome", issue: ctx.is.contains({ code: "invalid", expression: ctx.is.contains(/^subject\b/) }) } });
      },
    },
    "export-unknown-subject": {
      title: "unresolvable subject is rejected at kick-off: 404 not-found naming subject, never later",
      spec: "OperationDefinition-SQLExport.html#timing-of-rejection",
      features: ["op:sql-export"],
      test: async ctx => {
        const r = await ctx.fns.kickOff([ctx.fns.subject("x", "ViewDefinition/ftsof-nope")]);
        ctx.match(ctx.fns.reply(r), { status: 404, body: { resourceType: "OperationOutcome", issue: ctx.is.contains({ code: "not-found", expression: ctx.is.contains(/^subject\b/) }) } });
      },
    },
    "export-name-collision": {
      title: "[exp-13] two subject repetitions with the same output name are 400 invalid naming subject",
      spec: "OperationDefinition-SQLExport.html#output-name-clarification",
      features: ["op:sql-export"], fixtures: ["data"],
      test: async ctx => {
        const r = await ctx.fns.kickOff([ctx.fns.subject("demographics", VD), ctx.fns.subject("demographics", "ViewDefinition/ftsof-obs")]);
        ctx.match(ctx.fns.reply(r), { status: 400, body: { resourceType: "OperationOutcome", issue: ctx.is.contains({ code: "invalid", expression: ctx.is.contains(/^subject\b/) }) } });
      },
    },
    "export-several-subject-errors": {
      title: "[exp-17] problems in two subjects are reported together in one OperationOutcome, one issue each",
      spec: "OperationDefinition-SQLExport.html#rejected-requests",
      features: ["op:sql-export"],
      data: {
        // subject[0]: a canonical nothing resolves (404 not-found); subject[1]: a Library that is no SQL artefact (422 invalid)
        unknownCanonical: `${U}/ViewDefinition/ftsof-nope`,
        notAnArtefact: { resourceType: "Library", status: "active", type: { coding: [] } },
      },
      test: async ctx => {
        const { unknownCanonical, notAnArtefact } = ctx.test.data;
        const r = await ctx.fns.kickOff([
          { name: "subject", part: [{ name: "subjectCanonical", valueCanonical: unknownCanonical }] },
          { name: "subject", part: [{ name: "subjectResource", resource: notAnArtefact }] },
        ]);
        // which status the combined rejection takes is not settled (the spec's example says 400, the table 404 / 422)
        ctx.expect([400, 404, 422], r.text.slice(0, 500)).toContain(r.status);
        ctx.match(ctx.fns.reply(r), {
          body: {
            resourceType: "OperationOutcome",
            issue: ctx.is.every({ expression: ctx.is.contains(/^subject\b/) }),
          },
        });
        const issues = ctx.fns.list(ctx.fns.object(ctx.fns.reply(r).body).issue).map(i => ctx.fns.object(i));
        ctx.expect(issues.map(i => i.code).sort(), "one not-found and one invalid issue").toEqual(["invalid", "not-found"]);
      },
    },
    "export-sql-syntax-error": {
      title: "a SQL syntax error in a subject is rejected at kick-off with 422 invalid naming subject",
      spec: "OperationDefinition-SQLExport.html#timing-of-rejection",
      features: ["op:sql-export"], fixtures: ["data"],
      data: { subjectResource: sqlQuery("SELEC nope FROM pts", [{ resource: `${U}/ViewDefinition/ftsof-patients`, label: "pts" }]) },
      test: async ctx => {
        const r = await ctx.fns.kickOff([{ name: "subject", part: [{ name: "subjectResource", resource: ctx.test.data.subjectResource }] }]);
        ctx.match(ctx.fns.reply(r), { status: 422, body: { resourceType: "OperationOutcome", issue: ctx.is.contains({ code: "invalid", expression: ctx.is.contains(/^subject\b/) }) } });
      },
    },
    "export-fhirpath-error": {
      title: "an invalid FHIRPath expression in a ViewDefinition subject is rejected at kick-off with 422 invalid naming subject",
      spec: "OperationDefinition-SQLExport.html#timing-of-rejection",
      features: ["op:sql-export"],
      data: {
        view: {
          resourceType: "ViewDefinition", status: "active", resource: "Patient",
          select: [{ column: [{ name: "id", path: "id.(((", type: "id" }] }],
        },
      },
      test: async ctx => {
        const r = await ctx.fns.kickOff([{ name: "subject", part: [{ name: "subjectResource", resource: ctx.test.data.view }] }]);
        ctx.match(ctx.fns.reply(r), { status: 422, body: { resourceType: "OperationOutcome", issue: ctx.is.contains({ code: "invalid", expression: ctx.is.contains(/^subject\b/) }) } });
      },
    },
    "export-parameters-on-view": {
      title: "parameters on a ViewDefinition subject is 400 invalid naming parameters",
      spec: "OperationDefinition-SQLExport.html#parameter-passing",
      features: ["op:sql-export"], fixtures: ["data"],
      test: async ctx => {
        const r = await ctx.fns.kickOff([{
          name: "subject",
          part: [
            { name: "subjectCanonical", valueCanonical: `${U}/ViewDefinition/ftsof-patients` },
            { name: "parameters", resource: ctx.fns.P([{ name: "x", valueString: "y" }]) },
          ],
        }]);
        ctx.match(ctx.fns.reply(r), { status: 400, body: { resourceType: "OperationOutcome", issue: ctx.is.contains({ code: "invalid", expression: ctx.is.contains(/parameters/) }) } });
      },
    },

    // ---------------------------------------------------------------- parameters this operation does not offer
    "export-fhir-format": {
      title: "[com-16] _format=fhir on $sql-export is 400 invalid naming _format",
      spec: "operations-common.html#output-formats",
      features: ["op:sql-export"], fixtures: ["data"],
      test: async ctx => {
        const r = await ctx.fns.kickOff([ctx.fns.subject("x", VD), { name: "_format", valueCode: "fhir" }]);
        ctx.match(ctx.fns.reply(r), { status: 400, body: { resourceType: "OperationOutcome", issue: ctx.is.contains({ code: "invalid", expression: ctx.is.contains("_format") }) } });
      },
    },
    "export-parquet": {
      title: "[com-1] [exp-5] _format=parquet on a server without parquet is 400 not-supported",
      spec: "OperationDefinition-SQLExport.html#format-parameter-clarification",
      features: ["op:sql-export"], fixtures: ["data"],
      test: async ctx => {
        const cs = ctx.fns.object(ctx.ok(await ctx.server.capabilities()));
        if (Array.isArray(cs.format) && cs.format.some(f => /parquet/i.test(String(f)))) ctx.unsupported("the server declares parquet (MAY)");
        const r = await ctx.fns.kickOff([ctx.fns.subject("x", VD), { name: "_format", valueCode: "parquet" }]);
        if (r.status === 202) ctx.unsupported("the server accepts parquet (MAY)");
        ctx.match(ctx.fns.reply(r), { status: 400, body: { resourceType: "OperationOutcome", issue: ctx.is.contains({ code: "not-supported" }) } });
      },
    },
    "export-limit": {
      title: "[com-16] _limit on $sql-export is 400 invalid naming _limit",
      spec: "operations-common.html#parameter-asymmetries",
      features: ["op:sql-export"], fixtures: ["data"],
      test: async ctx => {
        const r = await ctx.fns.kickOff([ctx.fns.subject("x", VD), { name: "_limit", valueInteger: 1 }]);
        ctx.match(ctx.fns.reply(r), { status: 400, body: { resourceType: "OperationOutcome", issue: ctx.is.contains({ code: "invalid", expression: ctx.is.contains("_limit") }) } });
      },
    },
    "export-source-not-supported": {
      title: "[cap-5] a parameter the server does not support (source) is 400 not-supported naming it",
      spec: "operations-capability.html#partial-operation-support",
      features: ["op:sql-export"], fixtures: ["data"],
      test: async ctx => {
        // a server citing the guide's definition claims source (cap-4); one that does not support it leaves it out of
        // its own definition (cap-5) and rejects a request carrying it
        const def = await ctx.fns.operationDefinition("sql-export");
        if (def === "guide") return ctx.unsupported("the server cites the guide's $sql-export definition, so it claims to support source");
        if (def === null) return ctx.unsupported("the server's own $sql-export OperationDefinition cannot be read to see which parameters it supports");
        if (ctx.fns.list(def.parameter ?? []).some(p => ctx.fns.object(p).name === "source")) ctx.unsupported("the server declares source in its own $sql-export definition");
        const r = await ctx.fns.kickOff([ctx.fns.subject("x", VD), { name: "source", valueString: "s3://ftsof-bucket" }]);
        ctx.match(ctx.fns.reply(r), { status: 400, body: { resourceType: "OperationOutcome", issue: ctx.is.contains({ code: "not-supported", expression: ctx.is.contains("source") }) } });
      },
    },

    // ---------------------------------------------------------------- filters and supporting artefacts
    "export-patient-unknown": {
      title: "[com-10] [com-16] a patient the server cannot find is 400 not-found naming patient",
      spec: "operations-common.html#filter-resolution-errors",
      features: ["op:sql-export"], fixtures: ["data"],
      test: async ctx => {
        const r = await ctx.fns.kickOff([ctx.fns.subject("x", VD), { name: "patient", valueReference: { reference: "Patient/ftsof-nobody" } }]);
        ctx.match(ctx.fns.reply(r), { status: 400, body: { resourceType: "OperationOutcome", issue: ctx.is.contains({ code: "not-found", expression: ctx.is.contains("patient") }) } });
      },
    },
    "export-context-unmatched": {
      title: "a context entry matching no dependency of any subject is 400 invalid naming context and identifying the entry",
      spec: "operations-common.html#context-errors",
      features: ["op:sql-export"], fixtures: ["data"],
      data: {
        // Library/ftsof-count depends on ViewDefinition/ftsof-patients; this entry's url matches nothing
        context: {
          resourceType: "ViewDefinition", url: `${U}/ViewDefinition/ftsof-patient-veiw`, status: "active", resource: "Patient",
          select: [{ column: [{ name: "id", path: "getResourceKey()", type: "id" }] }],
        },
      },
      test: async ctx => {
        const r = await ctx.fns.kickOff([ctx.fns.subject("count", "Library/ftsof-count"), { name: "context", resource: ctx.test.data.context }]);
        ctx.match(ctx.fns.reply(r), { status: 400, body: { resourceType: "OperationOutcome", issue: ctx.is.contains({ code: "invalid", expression: ctx.is.contains("context") }) } });
        // "Every such response carries an OperationOutcome identifying the offending resource" (operations-common.html#context-errors)
        ctx.expect(r.text).toContain(ctx.test.data.context.url);
      },
    },
    "export-dependency-missing": {
      title: "a dependency neither supplied as context nor resolvable by the server is rejected at kick-off with 404 not-found",
      spec: "operations-common.html#context-errors",
      features: ["op:sql-export"],
      data: { subjectResource: sqlQuery("SELECT COUNT(*) AS n FROM ghost", [{ resource: `${U}/ViewDefinition/ftsof-ghost`, label: "ghost" }]) },
      test: async ctx => {
        const r = await ctx.fns.kickOff([{ name: "subject", part: [{ name: "name", valueString: "ghost" }, { name: "subjectResource", resource: ctx.test.data.subjectResource }] }]);
        ctx.match(ctx.fns.reply(r), { status: 404, body: { resourceType: "OperationOutcome", issue: ctx.is.contains({ code: "not-found" }) } });
      },
    },
  },
});
