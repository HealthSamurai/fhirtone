// SQL on FHIR v2 — $sql-run filtering (operations-common.html#filtering): patient, group and _since restrict the
// resources feeding a view before projection, and the status codes for values that cannot be resolved.
// Ported in part from sql-on-fhir.js tests/server/sqlRun.test.js (John Grimes, MIT).
//
// Data: data/sof.ndjson — patients, observations, groups, ViewDefinitions and SQLQuery Libraries, all ids "ftsof-",
// so the views only see our rows even on a server full of other data.
import { suite } from "../suite";
import { VD } from "../lib";

export default suite.defineCase({
  title: "$sql-run: filters",
  spec: "operations-common.html#filtering",
  config: { safe: [/\/\$sql-run(\?|$)/] }, // $sql-run is a safe operation even over POST

  fixtures: {
    data: { title: "ftsof-* patients, observations, groups, views, libraries", import: ["data/sof.ndjson"] },
  },

  tests: {
    // ---------------------------------------------------------------- patient
    "filter-patient-view": {
      title: "[com-9] patient restricts a Patient view to the named patient",
      features: ["op:sql-run"], fixtures: ["data"], readOnly: true,
      test: async ctx => {
        const r = await ctx.fns.get("$sql-run", { subjectReference: VD, patient: "Patient/ftsof-p1", _format: "json" });
        ctx.expect(r.status, r.text.slice(0, 500)).toBe(200);
        ctx.expect(ctx.fns.ids(ctx.fns.json(r.text))).toEqual(["ftsof-p1"]);
      },
    },
    "filter-patient": {
      title: "[com-9] patient keeps only that patient's compartment",
      features: ["op:sql-run"], fixtures: ["data"], readOnly: true,
      test: async ctx => {
        const r = await ctx.fns.get("$sql-run", { subjectReference: "ViewDefinition/ftsof-obs", patient: "Patient/ftsof-p2", _format: "json" });
        ctx.expect(r.status).toBe(200);
        ctx.expect(ctx.fns.ids(ctx.fns.json(r.text))).toEqual(["ftsof-o2", "ftsof-o3"]);
      },
    },
    "filter-two-patients": {
      title: "[com-9] patient repeated over GET names several patients",
      features: ["op:sql-run"], fixtures: ["data"], readOnly: true,
      test: async ctx => {
        const r = await ctx.fns.get("$sql-run", { subjectReference: "ViewDefinition/ftsof-obs", patient: ["Patient/ftsof-p1", "Patient/ftsof-p3"], _format: "json" });
        ctx.expect(ctx.fns.ids(ctx.fns.json(r.text))).toEqual(["ftsof-o1", "ftsof-o4"]);
      },
    },
    "filter-patient-post": {
      title: "[com-9] patient repeated over POST names several patients",
      features: ["op:sql-run"], fixtures: ["data"], readOnly: true,
      test: async ctx => {
        const r = await ctx.fns.post("$sql-run", { resourceType: "Parameters", parameter: [
          { name: "subjectReference", valueReference: { reference: VD } },
          { name: "patient", valueReference: { reference: "Patient/ftsof-p1" } },
          { name: "patient", valueReference: { reference: "Patient/ftsof-p2" } },
          { name: "_format", valueCode: "json" },
        ] });
        ctx.expect(r.status, r.text.slice(0, 500)).toBe(200);
        ctx.expect(ctx.fns.ids(ctx.fns.json(r.text))).toEqual(["ftsof-p1", "ftsof-p2"]);
      },
    },
    "filter-patient-sqlquery": {
      title: "[com-9] patient narrows the tables a SQLQuery reads from, before the SQL runs",
      features: ["op:sql-run"], fixtures: ["data"], readOnly: true,
      test: async ctx => {
        const r = await ctx.fns.post("$sql-run", { resourceType: "Parameters", parameter: [
          { name: "subjectReference", valueReference: { reference: "Library/ftsof-count" } },
          { name: "patient", valueReference: { reference: "Patient/ftsof-p2" } },
          { name: "_format", valueCode: "json" },
        ] });
        ctx.match(ctx.fns.reply(r), { status: 200, body: [{ gender: "female", n: 1 }] });
        ctx.expect(ctx.fns.json(r.text)).toHaveLength(1);
      },
    },
    "filter-patient-unknown": {
      title: "[com-10] [com-16] unknown patient is 400 not-found naming patient",
      features: ["op:sql-run"], fixtures: ["data"], readOnly: true,
      test: async ctx => {
        const r = await ctx.fns.get("$sql-run", { subjectReference: VD, patient: "Patient/ftsof-nobody" });
        ctx.match({ status: r.status, body: ctx.fns.json(r.text) }, { status: 400, body: { issue: ctx.is.contains({ code: "not-found", expression: ctx.is.contains("patient") }) } });
      },
    },

    // ---------------------------------------------------------------- group
    "filter-group": {
      title: "[com-11] group keeps only resources of its members",
      features: ["op:sql-run"], fixtures: ["data"], readOnly: true,
      test: async ctx => {
        const r = await ctx.fns.get("$sql-run", { subjectReference: "ViewDefinition/ftsof-obs", group: "Group/ftsof-g1", _format: "json" });
        ctx.expect(ctx.fns.ids(ctx.fns.json(r.text))).toEqual(["ftsof-o2", "ftsof-o3"]);
      },
    },
    "filter-group-view": {
      title: "[com-11] group restricts a Patient view to the Group's members",
      features: ["op:sql-run"], fixtures: ["data"], readOnly: true,
      test: async ctx => {
        const r = await ctx.fns.get("$sql-run", { subjectReference: VD, group: "Group/ftsof-g1", _format: "json" });
        ctx.expect(r.status, r.text.slice(0, 500)).toBe(200);
        ctx.expect(ctx.fns.ids(ctx.fns.json(r.text))).toEqual(["ftsof-p2"]);
      },
    },
    "filter-group-empty": {
      title: "[com-11] a Group without members yields no rows",
      features: ["op:sql-run"], fixtures: ["data"], readOnly: true,
      test: async ctx => {
        const r = await ctx.fns.get("$sql-run", { subjectReference: VD, group: "Group/ftsof-g-empty", _format: "json" });
        ctx.match(ctx.fns.reply(r), { status: 200, body: { $length: 0 } });
      },
    },
    "filter-group-unknown": {
      title: "[com-12] [com-16] unknown group is 400 not-found naming group",
      features: ["op:sql-run"], fixtures: ["data"], readOnly: true,
      test: async ctx => {
        const r = await ctx.fns.get("$sql-run", { subjectReference: VD, group: "Group/ftsof-nogroup" });
        ctx.match({ status: r.status, body: ctx.fns.json(r.text) }, { status: 400, body: { issue: ctx.is.contains({ code: "not-found", expression: ctx.is.contains("group") }) } });
      },
    },

    // ---------------------------------------------------------------- _since
    "filter-since": {
      title: "[since-filter] _since drops resources last updated before it",
      features: ["op:sql-run"], fixtures: ["data"], readOnly: true,
      test: async ctx => {
        const r = await ctx.fns.get("$sql-run", { subjectReference: VD, _since: "2022-01-01T00:00:00Z", _format: "json" });
        ctx.expect(ctx.fns.ids(ctx.fns.json(r.text))).toEqual(["ftsof-p2", "ftsof-p3"]);
      },
    },
    "filter-since-undated": {
      title: "[com-15] _since keeps resources updated after the instant; one without lastUpdated may be included",
      features: ["op:sql-run"], readOnly: true,
      data: {
        view: { resourceType: "ViewDefinition", status: "active", resource: "Patient", select: [{ column: [{ name: "id", path: "getResourceKey()", type: "id" }] }] },
        resource: [
          { resourceType: "Patient", id: "old", meta: { lastUpdated: "2020-01-01T00:00:00Z" } },
          { resourceType: "Patient", id: "new", meta: { lastUpdated: "2026-01-01T00:00:00Z" } },
          { resourceType: "Patient", id: "undated" },
        ],
        since: "2025-01-01T00:00:00Z",
      },
      test: async ctx => {
        const { view, resource, since } = ctx.test.data;
        const r = await ctx.fns.post("$sql-run", { resourceType: "Parameters", parameter: [
          { name: "subjectResource", resource: view },
          ...resource.map(resource => ({ name: "resource", resource })),
          { name: "_since", valueInstant: since },
          { name: "_format", valueCode: "json" },
        ] });
        ctx.expect(r.status, r.text.slice(0, 500)).toBe(200);
        const got = ctx.fns.ids(ctx.fns.json(r.text));
        // "old" changed before _since and SHALL be dropped; "undated" has no last-updated time, so it MAY be included
        ctx.expect(got.filter(id => id !== "undated")).toEqual(["new"]);
      },
    },

    // ---------------------------------------------------------------- unresolvable subject and filter
    "unknown-subject-and-patient": {
      title: "[com-16] [filter-resolution-errors] unknown subject + unknown patient → 404 reporting both, each issue naming its parameter",
      features: ["op:sql-run"], readOnly: true,
      test: async ctx => {
        const r = await ctx.fns.get("$sql-run", { subjectReference: "ViewDefinition/ftsof-nope", patient: "Patient/ftsof-nobody" });
        ctx.match(ctx.fns.reply(r), {
          status: 404,
          body: {
            resourceType: "OperationOutcome",
            issue: ctx.is.every({ expression: ctx.is.Array }),
          },
        });
        const issues = ctx.fns.list(ctx.fns.object(ctx.fns.json(r.text)).issue).map(i => ctx.fns.object(i));
        ctx.expect(issues.length).toBeGreaterThanOrEqual(2);
        const names = issues.flatMap(i => ctx.fns.list(i.expression).map(String));
        ctx.expect(names, "an issue naming patient").toContain("patient");
        ctx.expect(names.some(e => /subject/.test(e)), `an issue naming the subject, got ${names.join(", ")}`).toBe(true);
      },
    },
  },
});
