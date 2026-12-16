// SQL on FHIR v2 — $sql-run with a SQL subject (StructureDefinition-SQLQuery.html, StructureDefinition-SQLView.html):
// parameters, supporting artefacts in `context` (operations-common.html#context) and dependency resolution.
// Ported in part from sql-on-fhir.js tests/server/sqlRun.test.js (John Grimes, MIT).
//
// Data: data/sof.ndjson — patients, observations, groups, ViewDefinitions and SQLQuery/SQLView Libraries, all ids
// "ftsof-", so the views only see our rows even on a server full of other data.
import { suite } from "../suite";
import { VD, sqlQuery, sqlView } from "../lib";

export default suite.defineCase({
  title: "$sql-run: SQLQuery and SQLView subjects",
  spec: "StructureDefinition-SQLQuery.html",
  config: { safe: [/\/\$sql-run(\?|$)/] }, // $sql-run is a safe operation even over POST

  fixtures: {
    data: { title: "ftsof-* patients, observations, groups, views, libraries", import: ["data/sof.ndjson"] },
  },

  tests: {
    // ---------------------------------------------------------------- stored SQLQuery and parameters
    "run-sqlquery": {
      title: "a SQLQuery Library runs over its ViewDefinition dependency",
      features: ["op:sql-run"], fixtures: ["data"], readOnly: true,
      test: async ctx => {
        const r = await ctx.fns.get("$sql-run", { subjectReference: "Library/ftsof-count", _format: "json" });
        ctx.match({ status: r.status, body: ctx.fns.json(r.text) }, { status: 200, body: [{ gender: "female", n: 2 }, { gender: "male", n: 1 }] });
      },
    },
    "run-sqlquery-params": {
      title: "parameters bind by name to Library.parameter",
      features: ["op:sql-run"], fixtures: ["data"], readOnly: true,
      test: async ctx => {
        const r = await ctx.fns.post("$sql-run", { resourceType: "Parameters", parameter: [
          { name: "subjectReference", valueReference: { reference: "Library/ftsof-by-gender" } },
          { name: "parameters", resource: ctx.fns.P([{ name: "gender", valueString: "female" }]) },
          { name: "_format", valueCode: "json" },
        ] });
        ctx.match({ status: r.status, body: ctx.fns.json(r.text) }, { status: 200, body: [{ id: "ftsof-p2" }, { id: "ftsof-p3" }] });
      },
    },
    "sqlquery-params-wrong-type": {
      title: "parameters: a value whose type does not match the declared type is 400 invalid naming parameters",
      features: ["op:sql-run"], fixtures: ["data"], readOnly: true,
      test: async ctx => {
        // Library/ftsof-by-gender declares gender as a string; a valueInteger does not match it
        const r = await ctx.fns.post("$sql-run", { resourceType: "Parameters", parameter: [
          { name: "subjectReference", valueReference: { reference: "Library/ftsof-by-gender" } },
          { name: "parameters", resource: ctx.fns.P([{ name: "gender", valueInteger: 1 }]) },
        ] });
        ctx.match(ctx.fns.reply(r), { status: 400, body: { resourceType: "OperationOutcome", issue: ctx.is.contains({ code: "invalid", expression: ctx.is.contains("parameters") }) } });
      },
    },
    "run-params-on-view": {
      title: "parameters with a ViewDefinition subject is 400 invalid naming parameters",
      features: ["op:sql-run"], fixtures: ["data"], readOnly: true,
      test: async ctx => {
        const r = await ctx.fns.post("$sql-run", { resourceType: "Parameters", parameter: [
          { name: "subjectReference", valueReference: { reference: VD } },
          { name: "parameters", resource: ctx.fns.P([{ name: "x", valueString: "y" }]) },
        ] });
        ctx.match({ status: r.status, body: ctx.fns.json(r.text) }, { status: 400, body: { issue: ctx.is.contains({ code: "invalid", expression: ctx.is.contains("parameters") }) } });
      },
    },
    "run-resource-on-sql": {
      title: "resource with a SQLQuery subject is 400 invalid naming resource",
      features: ["op:sql-run"], fixtures: ["data"], readOnly: true,
      test: async ctx => {
        const r = await ctx.fns.post("$sql-run", { resourceType: "Parameters", parameter: [
          { name: "subjectReference", valueReference: { reference: "Library/ftsof-count" } },
          { name: "resource", resource: { resourceType: "Patient", id: "x" } },
        ] });
        ctx.match({ status: r.status, body: ctx.fns.json(r.text) }, { status: 400, body: { issue: ctx.is.contains({ code: "invalid", expression: ctx.is.contains("resource") }) } });
      },
    },
    "sqlquery-duplicate-label": {
      title: "a SQLQuery with two dependencies sharing a label is 422 invalid",
      features: ["op:sql-run"], fixtures: ["data"], readOnly: true,
      data: {
        // labels SHALL be unique within the Library (SQLQuery, Table Aliases)
        subjectResource: sqlQuery("SELECT 1 AS n FROM p", [
          { resource: "http://fhirtone.dev/sof/ViewDefinition/ftsof-patients", label: "p" },
          { resource: "http://fhirtone.dev/sof/ViewDefinition/ftsof-obs", label: "p" },
        ]),
      },
      test: async ctx => {
        const r = await ctx.fns.post("$sql-run", { resourceType: "Parameters", parameter: [{ name: "subjectResource", resource: ctx.test.data.subjectResource }] });
        ctx.match(ctx.fns.reply(r), { status: 422, body: { resourceType: "OperationOutcome", issue: ctx.is.contains({ code: "invalid" }) } });
      },
    },

    // ---------------------------------------------------------------- SQLView
    "sqlview-types": {
      title: "[viewdef-7] booleans and numbers keep their JSON types through a stored SQLView",
      features: ["op:sql-run"], fixtures: ["data"], readOnly: true,
      data: {
        // Library/ftsof-births-n is the SQLView "SELECT id, multiple_birth, 42 AS n FROM b" over ViewDefinition/ftsof-births
        subjectResource: sqlQuery("SELECT id, multiple_birth, n FROM v WHERE id = 'ftsof-p1'", [{ resource: "http://fhirtone.dev/sof/Library/ftsof-births-n", label: "v" }]),
      },
      test: async ctx => {
        const r = await ctx.fns.post("$sql-run", { resourceType: "Parameters", parameter: [{ name: "subjectResource", resource: ctx.test.data.subjectResource }, { name: "_format", valueCode: "json" }] });
        ctx.match(ctx.fns.reply(r), { status: 200 });
        ctx.expect(ctx.fns.json(r.text)).toEqual([{ id: "ftsof-p1", multiple_birth: false, n: 42 }]);
      },
    },
    "sqlview-subject": {
      title: "a stored SQLView runs as the subject itself",
      features: ["op:sql-run"], fixtures: ["data"], readOnly: true,
      test: async ctx => {
        // Library/ftsof-births-n is the SQLView "SELECT id, multiple_birth, 42 AS n FROM b" over ViewDefinition/ftsof-births
        const r = await ctx.fns.get("$sql-run", { subjectReference: "Library/ftsof-births-n", _format: "json" });
        ctx.match(ctx.fns.reply(r), { status: 200, body: { $length: 3, $every: { n: 42 } } });
        ctx.expect(ctx.fns.ids(ctx.fns.json(r.text))).toEqual(["ftsof-p1", "ftsof-p2", "ftsof-p3"]);
      },
    },

    // ---------------------------------------------------------------- context: supporting artefacts
    "context-adhoc": {
      title: "fully ad hoc: an inline SQLQuery over an inline ViewDefinition supplied as context",
      features: ["op:sql-run"], fixtures: ["data"], readOnly: true,
      data: {
        subjectResource: sqlQuery("SELECT COUNT(*) AS n FROM p", [{ resource: "http://fhirtone.dev/sof/ViewDefinition/ftsof-adhoc-patients", label: "p" }]),
        context: {
          resourceType: "ViewDefinition", url: "http://fhirtone.dev/sof/ViewDefinition/ftsof-adhoc-patients", status: "active", resource: "Patient",
          where: [{ path: "id.startsWith('ftsof-')" }],
          select: [{ column: [{ name: "id", path: "getResourceKey()", type: "id" }, { name: "gender", path: "gender", type: "code" }] }],
        },
      },
      test: async ctx => {
        const { subjectResource, context } = ctx.test.data;
        const r = await ctx.fns.post("$sql-run", { resourceType: "Parameters", parameter: [{ name: "subjectResource", resource: subjectResource }, { name: "context", resource: context }, { name: "_format", valueCode: "json" }] });
        ctx.match(ctx.fns.reply(r), { status: 200, body: [{ n: 3 }] });
      },
    },
    "context-precedence": {
      title: "a context entry outranks the stored artefact with the same canonical url",
      features: ["op:sql-run"], fixtures: ["data"], readOnly: true,
      data: {
        // the stored ftsof-patients view has no column "source": the query only works with the supplied entry
        subjectResource: sqlQuery("SELECT DISTINCT source FROM pts", [{ resource: "http://fhirtone.dev/sof/ViewDefinition/ftsof-patients", label: "pts" }]),
        context: {
          resourceType: "ViewDefinition", url: "http://fhirtone.dev/sof/ViewDefinition/ftsof-patients", status: "active", resource: "Patient",
          where: [{ path: "id.startsWith('ftsof-')" }],
          select: [{ column: [{ name: "id", path: "getResourceKey()", type: "id" }, { name: "source", path: "'context'", type: "string" }] }],
        },
      },
      test: async ctx => {
        const { subjectResource, context } = ctx.test.data;
        const r = await ctx.fns.post("$sql-run", { resourceType: "Parameters", parameter: [{ name: "subjectResource", resource: subjectResource }, { name: "context", resource: context }, { name: "_format", valueCode: "json" }] });
        ctx.match(ctx.fns.reply(r), { status: 200, body: [{ source: "context" }] });
      },
    },
    "context-transitive": {
      title: "context entries are matched through a supplied SQLView's own dependencies",
      features: ["op:sql-run"], fixtures: ["data"], readOnly: true,
      data: {
        subjectResource: sqlQuery("SELECT COUNT(*) AS n FROM f", [{ resource: "http://fhirtone.dev/sof/Library/ftsof-adhoc-females", label: "f" }]),
        context: [
          sqlView("http://fhirtone.dev/sof/Library/ftsof-adhoc-females", "SELECT id FROM p WHERE gender = 'female'", [{ resource: "http://fhirtone.dev/sof/ViewDefinition/ftsof-adhoc-patients", label: "p" }]),
          {
            resourceType: "ViewDefinition", url: "http://fhirtone.dev/sof/ViewDefinition/ftsof-adhoc-patients", status: "active", resource: "Patient",
            where: [{ path: "id.startsWith('ftsof-')" }],
            select: [{ column: [{ name: "id", path: "getResourceKey()", type: "id" }, { name: "gender", path: "gender", type: "code" }] }],
          },
        ],
      },
      test: async ctx => {
        const { subjectResource, context } = ctx.test.data;
        const r = await ctx.fns.post("$sql-run", { resourceType: "Parameters", parameter: [
          { name: "subjectResource", resource: subjectResource },
          ...context.map(resource => ({ name: "context", resource })),
          { name: "_format", valueCode: "json" },
        ] });
        ctx.match(ctx.fns.reply(r), { status: 200, body: [{ n: 2 }] });
      },
    },
    "context-union-view": {
      title: "a unionAll ViewDefinition supplied as context is one table to the SQL",
      features: ["op:sql-run"], fixtures: ["data"], readOnly: true,
      data: {
        subjectResource: sqlQuery("SELECT COUNT(DISTINCT family) AS n FROM u", [{ resource: "http://fhirtone.dev/sof/ViewDefinition/ftsof-adhoc-names", label: "u" }]),
        context: {
          resourceType: "ViewDefinition", url: "http://fhirtone.dev/sof/ViewDefinition/ftsof-adhoc-names", status: "active", resource: "Patient",
          where: [{ path: "id.startsWith('ftsof-')" }],
          select: [
            { column: [{ name: "id", path: "getResourceKey()", type: "id" }] },
            {
              unionAll: [
                { forEach: "name", column: [{ name: "family", path: "family", type: "string" }] },
                { forEach: "contact.name", column: [{ name: "family", path: "family", type: "string" }] },
              ],
            },
          ],
        },
      },
      test: async ctx => {
        const { subjectResource, context } = ctx.test.data;
        const r = await ctx.fns.post("$sql-run", { resourceType: "Parameters", parameter: [{ name: "subjectResource", resource: subjectResource }, { name: "context", resource: context }, { name: "_format", valueCode: "json" }] });
        // Alpha, Beta, Gamma from name and Delta from contact.name
        ctx.match(ctx.fns.reply(r), { status: 200, body: [{ n: 4 }] });
      },
    },
    "context-unmatched": {
      title: "a context entry matching no dependency is 400 invalid naming context and identifying the entry",
      features: ["op:sql-run"], fixtures: ["data"], readOnly: true,
      data: {
        subjectResource: sqlQuery("SELECT COUNT(*) AS n FROM pts", [{ resource: "http://fhirtone.dev/sof/ViewDefinition/ftsof-patients", label: "pts" }]),
        context: {
          resourceType: "ViewDefinition", url: "http://fhirtone.dev/sof/ViewDefinition/ftsof-typo", status: "active", resource: "Patient",
          select: [{ column: [{ name: "id", path: "getResourceKey()", type: "id" }] }],
        },
      },
      test: async ctx => {
        const { subjectResource, context } = ctx.test.data;
        const r = await ctx.fns.post("$sql-run", { resourceType: "Parameters", parameter: [{ name: "subjectResource", resource: subjectResource }, { name: "context", resource: context }] });
        ctx.match(ctx.fns.reply(r), { status: 400, body: { resourceType: "OperationOutcome", issue: ctx.is.contains({ code: "invalid", expression: ctx.is.contains("context") }) } });
        // "Every such response carries an OperationOutcome identifying the offending resource" (operations-common.html#context-errors)
        ctx.expect(r.text).toContain(context.url);
      },
    },
    "context-typo-beats-404": {
      title: "a mistyped context entry is reported as 400 naming context, not as a 404 on the dependency it missed",
      features: ["op:sql-run"], fixtures: ["data"], readOnly: true,
      data: {
        // the spec's worked example: the dependency is on neither the server nor in context, because its entry has a typo
        subjectResource: sqlQuery("SELECT COUNT(*) AS n FROM p", [{ resource: "http://fhirtone.dev/sof/ViewDefinition/ftsof-patient-view", label: "p" }]),
        context: {
          resourceType: "ViewDefinition", url: "http://fhirtone.dev/sof/ViewDefinition/ftsof-patient-veiw", status: "active", resource: "Patient",
          select: [{ column: [{ name: "id", path: "getResourceKey()", type: "id" }] }],
        },
      },
      test: async ctx => {
        const { subjectResource, context } = ctx.test.data;
        const r = await ctx.fns.post("$sql-run", { resourceType: "Parameters", parameter: [{ name: "subjectResource", resource: subjectResource }, { name: "context", resource: context }] });
        ctx.match(ctx.fns.reply(r), { status: 400, body: { resourceType: "OperationOutcome", issue: ctx.is.contains({ code: "invalid", expression: ctx.is.contains("context") }) } });
      },
    },
    "context-no-url": {
      title: "a context entry without url is 400 invalid naming context",
      features: ["op:sql-run"], fixtures: ["data"], readOnly: true,
      data: {
        subjectResource: sqlQuery("SELECT 1 AS n FROM pts", [{ resource: "http://fhirtone.dev/sof/ViewDefinition/ftsof-patients", label: "pts" }]),
        context: { resourceType: "ViewDefinition", status: "active", resource: "Patient", select: [{ column: [{ name: "id", path: "getResourceKey()", type: "id" }] }] },
      },
      test: async ctx => {
        const { subjectResource, context } = ctx.test.data;
        const r = await ctx.fns.post("$sql-run", { resourceType: "Parameters", parameter: [{ name: "subjectResource", resource: subjectResource }, { name: "context", resource: context }] });
        ctx.match(ctx.fns.reply(r), { status: 400, body: { resourceType: "OperationOutcome", issue: ctx.is.contains({ code: "invalid", expression: ctx.is.contains("context") }) } });
      },
    },
    "context-duplicate-url": {
      title: "two context entries sharing a url are 400 invalid naming context",
      features: ["op:sql-run"], fixtures: ["data"], readOnly: true,
      data: {
        subjectResource: sqlQuery("SELECT 1 AS n FROM p", [{ resource: "http://fhirtone.dev/sof/ViewDefinition/ftsof-dup", label: "p" }]),
        context: {
          resourceType: "ViewDefinition", url: "http://fhirtone.dev/sof/ViewDefinition/ftsof-dup", status: "active", resource: "Patient",
          where: [{ path: "id.startsWith('ftsof-')" }],
          select: [{ column: [{ name: "id", path: "getResourceKey()", type: "id" }] }],
        },
      },
      test: async ctx => {
        const { subjectResource, context } = ctx.test.data;
        const r = await ctx.fns.post("$sql-run", { resourceType: "Parameters", parameter: [{ name: "subjectResource", resource: subjectResource }, { name: "context", resource: context }, { name: "context", resource: context }] });
        ctx.match(ctx.fns.reply(r), { status: 400, body: { resourceType: "OperationOutcome", issue: ctx.is.contains({ code: "invalid", expression: ctx.is.contains("context") }) } });
      },
    },
    "context-on-view": {
      title: "context with a ViewDefinition subject is 400 invalid naming context: nothing can match it",
      features: ["op:sql-run"], fixtures: ["data"], readOnly: true,
      data: {
        context: {
          resourceType: "ViewDefinition", url: "http://fhirtone.dev/sof/ViewDefinition/ftsof-unused", status: "active", resource: "Patient",
          select: [{ column: [{ name: "id", path: "getResourceKey()", type: "id" }] }],
        },
      },
      test: async ctx => {
        const r = await ctx.fns.post("$sql-run", { resourceType: "Parameters", parameter: [{ name: "subjectReference", valueReference: { reference: VD } }, { name: "context", resource: ctx.test.data.context }] });
        ctx.match(ctx.fns.reply(r), { status: 400, body: { resourceType: "OperationOutcome", issue: ctx.is.contains({ code: "invalid", expression: ctx.is.contains("context") }) } });
      },
    },
    "dependency-missing": {
      title: "a dependency neither supplied as context nor resolvable by the server is 404 not-found",
      features: ["op:sql-run"], fixtures: ["data"], readOnly: true,
      data: { subjectResource: sqlQuery("SELECT 1 AS n FROM ghost", [{ resource: "http://fhirtone.dev/sof/ViewDefinition/ftsof-ghost", label: "ghost" }]) },
      test: async ctx => {
        const r = await ctx.fns.post("$sql-run", { resourceType: "Parameters", parameter: [{ name: "subjectResource", resource: ctx.test.data.subjectResource }] });
        ctx.match(ctx.fns.reply(r), { status: 404, body: { resourceType: "OperationOutcome", issue: ctx.is.contains({ code: "not-found" }) } });
      },
    },
  },
});
