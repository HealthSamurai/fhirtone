// SQL on FHIR v2 — $sql-run filtering (operations-common.html#filtering): patient, group and _since restrict the
// resources feeding a view before projection, and the status codes for values that cannot be resolved.
// Ported in part from sql-on-fhir.js tests/server/sqlRun.test.js (John Grimes, MIT).
//
// Each test is written out: the request as it goes over the wire (GET with its query, POST with its Parameters) and
// the whole expected answer in one ctx.match. ctx.fns.get / ctx.fns.post parse the body by its Content-Type
// (json → rows; an error → the OperationOutcome).
//
// Data: data/sof.ndjson — patients, observations, groups, ViewDefinitions and SQLQuery Libraries, all ids "ftsof-",
// so the views only see our rows even on a server full of other data:
//   Patient ftsof-p1 (lastUpdated 2020-01-01), ftsof-p2 female, ftsof-p3 female (both lastUpdated 2024-06-01)
//   Observation ftsof-o1 → p1, ftsof-o2 and ftsof-o3 → p2, ftsof-o4 → p3
//   Group ftsof-g1 (member p2), Group ftsof-g-empty (no members)
//   ViewDefinition/ftsof-patients (id, gender, birth_date), ViewDefinition/ftsof-obs (id, patient, value)
//   Library/ftsof-count: SELECT gender, COUNT(*) AS n FROM pts GROUP BY gender ORDER BY gender (pts = ftsof-patients)
import { suite } from "../suite";

export default suite.defineCase({
  title: "$sql-run: filters",
  spec: "operations-common.html#filtering",
  quote: [
    "Both accept the same three filtering parameters, with the same cardinalities and the same meaning.",
    "They constrain the FHIR resources that feed a view before projection, and hence what appears in the result.",
  ],
  config: { safe: [/\/\$sql-run(\?|$)/] }, // $sql-run is a safe operation even over POST

  fixtures: {
    data: {
      title: "ftsof-* patients, observations, groups, views, libraries",
      import: ["data/sof.ndjson"],
    },
  },

  tests: {
    // ---------------------------------------------------------------- patient
    "filter-patient-view": {
      title: "[com-9] patient restricts a Patient view to the named patient",
      spec: "operations-common.html#com-9",
      quote:
        "When provided, the server SHALL NOT return resources in the patient compartments belonging to patients outside of this list.",
      features: ["op:sql-run"],
      fixtures: ["data"],
      readOnly: true,
      test: async ctx => {
        const r = await ctx.fns.get({
          path: "$sql-run",
          query: {
            subjectReference: "ViewDefinition/ftsof-patients",
            patient: "Patient/ftsof-p1",
            _format: "json",
          },
        });
        ctx.match(r, { status: 200, body: ctx.is.unordered([{ id: "ftsof-p1" }]) });
      },
    },
    "filter-patient": {
      title: "[com-9] patient keeps only that patient's compartment",
      spec: "operations-common.html#com-9",
      quote:
        "When provided, the server SHALL NOT return resources in the patient compartments belonging to patients outside of this list.",
      features: ["op:sql-run"],
      fixtures: ["data"],
      readOnly: true,
      test: async ctx => {
        const r = await ctx.fns.get({
          path: "$sql-run",
          query: {
            subjectReference: "ViewDefinition/ftsof-obs",
            patient: "Patient/ftsof-p2",
            _format: "json",
          },
        });
        ctx.match(r, {
          status: 200,
          body: ctx.is.unordered([{ id: "ftsof-o2" }, { id: "ftsof-o3" }]),
        });
      },
    },
    "filter-two-patients": {
      title: "[com-9] patient repeated over GET names several patients",
      spec: "operations-common.html#com-9",
      quote: [
        "When provided, the server SHALL NOT return resources in the patient compartments belonging to patients outside of this list.",
        {
          spec: "operations-common.html#filtering",
          text: "patient | Reference | 0..* | The patient compartments of the supplied patients",
        },
      ],
      features: ["op:sql-run"],
      fixtures: ["data"],
      readOnly: true,
      test: async ctx => {
        const r = await ctx.fns.get({
          path: "$sql-run",
          query: {
            subjectReference: "ViewDefinition/ftsof-obs",
            patient: ["Patient/ftsof-p1", "Patient/ftsof-p3"],
            _format: "json",
          },
        });
        ctx.match(r, {
          status: 200,
          body: ctx.is.unordered([{ id: "ftsof-o1" }, { id: "ftsof-o4" }]),
        });
      },
    },
    "filter-patient-post": {
      title: "[com-9] patient repeated over POST names several patients",
      spec: "operations-common.html#com-9",
      quote: [
        "When provided, the server SHALL NOT return resources in the patient compartments belonging to patients outside of this list.",
        {
          spec: "operations-common.html#filtering",
          text: "patient | Reference | 0..* | The patient compartments of the supplied patients",
        },
      ],
      features: ["op:sql-run"],
      fixtures: ["data"],
      readOnly: true,
      test: async ctx => {
        const r = await ctx.fns.post({
          path: "$sql-run",
          body: {
            resourceType: "Parameters",
            parameter: [
              {
                name: "subjectReference",
                valueReference: { reference: "ViewDefinition/ftsof-patients" },
              },
              { name: "patient", valueReference: { reference: "Patient/ftsof-p1" } },
              { name: "patient", valueReference: { reference: "Patient/ftsof-p2" } },
              { name: "_format", valueCode: "json" },
            ],
          },
        });
        ctx.match(r, {
          status: 200,
          body: ctx.is.unordered([{ id: "ftsof-p1" }, { id: "ftsof-p2" }]),
        });
      },
    },
    "filter-patient-sqlquery": {
      title: "[com-9] patient narrows the tables a SQLQuery reads from, before the SQL runs",
      spec: "operations-common.html#filtering",
      quote:
        "Where a subject is a SQLQuery or SQLView that means the filter applies to the resources feeding its dependency views, before the SQL executes: the SQL sees tables already narrowed to the requested scope, rather than being expected to express the filter itself.",
      features: ["op:sql-run"],
      fixtures: ["data"],
      readOnly: true,
      test: async ctx => {
        // Library/ftsof-count: SELECT gender, COUNT(*) AS n FROM pts GROUP BY gender ORDER BY gender
        const r = await ctx.fns.post({
          path: "$sql-run",
          body: {
            resourceType: "Parameters",
            parameter: [
              { name: "subjectReference", valueReference: { reference: "Library/ftsof-count" } },
              { name: "patient", valueReference: { reference: "Patient/ftsof-p2" } },
              { name: "_format", valueCode: "json" },
            ],
          },
        });
        ctx.match(r, { status: 200, body: ctx.is.unordered([{ gender: "female", n: 1 }]) });
      },
    },
    "filter-patient-unknown": {
      title: "[com-10] [com-16] unknown patient is 400 not-found naming patient",
      spec: "operations-common.html#com-10",
      quote: [
        "If a client supplies a patient naming a resource the server cannot find, the server SHALL respond 400 Bad Request with an OperationOutcome whose expression names the patient parameter",
        {
          spec: "operations-common.html#com-16",
          text: "The response SHALL carry an OperationOutcome whose expression names the parameter at fault. issue.code remains not-found, since that describes the underlying condition accurately even where the HTTP status does not.",
        },
      ],
      features: ["op:sql-run"],
      fixtures: ["data"],
      readOnly: true,
      test: async ctx => {
        const r = await ctx.fns.get({
          path: "$sql-run",
          query: {
            subjectReference: "ViewDefinition/ftsof-patients",
            patient: "Patient/ftsof-nobody",
          },
        });
        ctx.match(r, {
          status: 400,
          body: {
            issue: ctx.is.contains({ code: "not-found", expression: ctx.is.contains("patient") }),
          },
        });
      },
    },

    // ---------------------------------------------------------------- group
    "filter-group": {
      title: "[com-11] group keeps only resources of its members",
      spec: "operations-common.html#com-11",
      quote:
        "When provided, the server SHALL NOT return resources that are not a member of the supplied Group.",
      features: ["op:sql-run"],
      fixtures: ["data"],
      readOnly: true,
      test: async ctx => {
        const r = await ctx.fns.get({
          path: "$sql-run",
          query: {
            subjectReference: "ViewDefinition/ftsof-obs",
            group: "Group/ftsof-g1",
            _format: "json",
          },
        });
        ctx.match(r, {
          status: 200,
          body: ctx.is.unordered([{ id: "ftsof-o2" }, { id: "ftsof-o3" }]),
        });
      },
    },
    "filter-group-view": {
      title: "[com-11] group restricts a Patient view to the Group's members",
      spec: "operations-common.html#com-11",
      quote:
        "When provided, the server SHALL NOT return resources that are not a member of the supplied Group.",
      features: ["op:sql-run"],
      fixtures: ["data"],
      readOnly: true,
      test: async ctx => {
        const r = await ctx.fns.get({
          path: "$sql-run",
          query: {
            subjectReference: "ViewDefinition/ftsof-patients",
            group: "Group/ftsof-g1",
            _format: "json",
          },
        });
        ctx.match(r, { status: 200, body: ctx.is.unordered([{ id: "ftsof-p2" }]) });
      },
    },
    "filter-group-empty": {
      title: "[com-11] a Group without members yields no rows",
      spec: "operations-common.html#com-11",
      quote:
        "When provided, the server SHALL NOT return resources that are not a member of the supplied Group.",
      features: ["op:sql-run"],
      fixtures: ["data"],
      readOnly: true,
      test: async ctx => {
        const r = await ctx.fns.get({
          path: "$sql-run",
          query: {
            subjectReference: "ViewDefinition/ftsof-patients",
            group: "Group/ftsof-g-empty",
            _format: "json",
          },
        });
        ctx.match(r, { status: 200, body: ctx.is.length(0) });
      },
    },
    "filter-group-unknown": {
      title: "[com-12] [com-16] unknown group is 400 not-found naming group",
      spec: "operations-common.html#com-12",
      quote: [
        "If a client supplies a group naming a resource the server cannot find, the server SHALL respond 400 Bad Request with an OperationOutcome whose expression names the group parameter",
        {
          spec: "operations-common.html#com-16",
          text: "The response SHALL carry an OperationOutcome whose expression names the parameter at fault. issue.code remains not-found, since that describes the underlying condition accurately even where the HTTP status does not.",
        },
      ],
      features: ["op:sql-run"],
      fixtures: ["data"],
      readOnly: true,
      test: async ctx => {
        const r = await ctx.fns.get({
          path: "$sql-run",
          query: {
            subjectReference: "ViewDefinition/ftsof-patients",
            group: "Group/ftsof-nogroup",
          },
        });
        ctx.match(r, {
          status: 400,
          body: {
            issue: ctx.is.contains({ code: "not-found", expression: ctx.is.contains("group") }),
          },
        });
      },
    },

    // ---------------------------------------------------------------- _since
    "filter-since": {
      title: "[since-filter] _since drops resources last updated before it",
      spec: "operations-common.html#since-filter",
      quote:
        "Resources will be included in the response if their state has changed after the supplied time (e.g., if Resource.meta.lastUpdated is later than the supplied _since time).",
      features: ["op:sql-run"],
      fixtures: ["data"],
      readOnly: true,
      test: async ctx => {
        // ftsof-p1 was last updated 2020-01-01, ftsof-p2 and ftsof-p3 on 2024-06-01
        const r = await ctx.fns.get({
          path: "$sql-run",
          query: {
            subjectReference: "ViewDefinition/ftsof-patients",
            _since: "2022-01-01T00:00:00Z",
            _format: "json",
          },
        });
        ctx.match(r, {
          status: 200,
          body: ctx.is.unordered([{ id: "ftsof-p2" }, { id: "ftsof-p3" }]),
        });
      },
    },
    "filter-since-undated": {
      title:
        "[com-15] _since keeps resources updated after the instant; one without lastUpdated may be included",
      spec: "operations-common.html#com-15",
      quote: [
        {
          spec: "operations-common.html#since-filter",
          text: "Resources will be included in the response if their state has changed after the supplied time (e.g., if Resource.meta.lastUpdated is later than the supplied _since time).",
        },
        "For resources where the server does not maintain a last updated time, the server MAY include these resources in a response irrespective of the _since value supplied by a client.",
      ],
      features: ["op:sql-run"],
      readOnly: true,
      test: async ctx => {
        const r = await ctx.fns.post({
          path: "$sql-run",
          body: {
            resourceType: "Parameters",
            parameter: [
              {
                name: "subjectResource",
                resource: {
                  resourceType: "ViewDefinition",
                  status: "active",
                  resource: "Patient",
                  select: [{ column: [{ name: "id", path: "getResourceKey()", type: "id" }] }],
                },
              },
              {
                name: "resource",
                resource: {
                  resourceType: "Patient",
                  id: "old",
                  meta: { lastUpdated: "2020-01-01T00:00:00Z" },
                },
              },
              {
                name: "resource",
                resource: {
                  resourceType: "Patient",
                  id: "new",
                  meta: { lastUpdated: "2026-01-01T00:00:00Z" },
                },
              },
              { name: "resource", resource: { resourceType: "Patient", id: "undated" } },
              { name: "_since", valueInstant: "2025-01-01T00:00:00Z" },
              { name: "_format", valueCode: "json" },
            ],
          },
        });
        // "old" changed before _since and SHALL be dropped; "undated" has no last-updated time, so it MAY be included
        ctx.match(r, {
          status: 200,
          body: ctx.is.oneOf(
            ctx.is.unordered([{ id: "new" }]),
            ctx.is.unordered([{ id: "new" }, { id: "undated" }]),
          ),
        });
      },
    },

    // ---------------------------------------------------------------- status code for a value that cannot be resolved
    "unknown-subject-and-patient": {
      title:
        "[com-16] [filter-resolution-errors] unknown subject + unknown patient → 404 reporting both, each issue naming its parameter",
      spec: "operations-common.html#filter-resolution-errors",
      quote: [
        "Where a request supplies both an unresolvable filter value and an unresolvable subject, the subject failure is the more fundamental, so the response is 404 Not Found and the OperationOutcome reports both issues.",
        {
          spec: "operations-common.html#com-16",
          text: "The response SHALL carry an OperationOutcome whose expression names the parameter at fault.",
        },
      ],
      features: ["op:sql-run"],
      readOnly: true,
      test: async ctx => {
        const r = await ctx.fns.get({
          path: "$sql-run",
          query: {
            subjectReference: "ViewDefinition/ftsof-nope",
            patient: "Patient/ftsof-nobody",
          },
        });
        ctx.match(r, {
          status: 404,
          body: {
            resourceType: "OperationOutcome",
            // two issues at least, every one naming its parameter: one patient, one the subject
            issue: ctx.is.every({ expression: ctx.is.Array }),
          },
        });
        ctx.match(r.body, {
          issue: ctx.is.length(n => n >= 2),
        });
        ctx.match(r.body, {
          issue: ctx.is.contains({ expression: ctx.is.contains("patient") }),
        });
        ctx.match(r.body, {
          issue: ctx.is.contains({ expression: ctx.is.contains(/subject/) }),
        });
      },
    },
  },
});
