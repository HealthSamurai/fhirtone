// SQL on FHIR v2 — $sql-run (OperationDefinition-SQLRun.html): naming the subject, inline resources, request
// validation and the error table. Ported in part from sql-on-fhir.js tests/server/sqlRun.test.js (John Grimes, MIT).
//
// Each test is written out: the request as it goes over the wire (GET with its query, POST with its Parameters) and
// the whole expected answer in one ctx.match. ctx.fns.get / ctx.fns.post parse the body by its Content-Type
// (json, ndjson → rows; csv → row objects by the header; an error → the OperationOutcome).
//
// Data: data/sof.ndjson — patients, observations, groups, ViewDefinitions and SQLQuery/SQLView Libraries, all ids
// "ftsof-", so the views only see our rows even on a server full of other data:
//   ViewDefinition/ftsof-patients (url http://fhirtone.dev/sof/ViewDefinition/ftsof-patients): id, gender, birth_date
//   Patient ftsof-p1 male 1980-01-01, ftsof-p2 female 1990-05-05, ftsof-p3 female 2001-09-09
import { suite } from "../suite";

export default suite.defineCase({
  title: "$sql-run: subject, inline resources, validation",
  spec: "OperationDefinition-SQLRun.html",
  config: { safe: [/\/\$sql-run(\?|$)/] }, // $sql-run is a safe operation even over POST

  fixtures: {
    data: { title: "ftsof-* patients, observations, groups, views, libraries", import: ["data/sof.ndjson"] },
  },

  tests: {
    // ---------------------------------------------------------------- naming the subject
    "run-reference": {
      title: "[run-1] subjectReference over GET runs a stored ViewDefinition",
      features: ["op:sql-run"], fixtures: ["data"], readOnly: true,
      test: async ctx => {
        const r = await ctx.fns.get("$sql-run", { subjectReference: "ViewDefinition/ftsof-patients", _format: "json" });
        ctx.match(r, {
          status: 200,
          headers: { "content-type": /application\/json/ },
          body: ctx.is.unordered([
            { id: "ftsof-p1", gender: "male", birth_date: "1980-01-01" },
            { id: "ftsof-p2", gender: "female", birth_date: "1990-05-05" },
            { id: "ftsof-p3", gender: "female", birth_date: "2001-09-09" },
          ]),
        });
      },
    },
    "run-canonical": {
      title: "[run-1] subjectCanonical over GET runs a stored ViewDefinition",
      features: ["op:sql-run"], fixtures: ["data"], readOnly: true,
      test: async ctx => {
        const r = await ctx.fns.get("$sql-run", { subjectCanonical: "http://fhirtone.dev/sof/ViewDefinition/ftsof-patients", _format: "json" });
        ctx.match(r, {
          status: 200,
          body: ctx.is.unordered([
            { id: "ftsof-p1", gender: "male", birth_date: "1980-01-01" },
            { id: "ftsof-p2", gender: "female", birth_date: "1990-05-05" },
            { id: "ftsof-p3", gender: "female", birth_date: "2001-09-09" },
          ]),
        });
      },
    },
    "run-canonical-version-mismatch": {
      title: "subjectCanonical pinning a version the server does not hold is 404 not-found naming the subject",
      features: ["op:sql-run"], fixtures: ["data"], readOnly: true,
      test: async ctx => {
        const r = await ctx.fns.get("$sql-run", { subjectCanonical: "http://fhirtone.dev/sof/ViewDefinition/ftsof-patients|9.9.9", _format: "json" });
        ctx.match(r, {
          status: 404,
          body: { resourceType: "OperationOutcome", issue: ctx.is.contains({ code: "not-found", expression: ctx.is.contains(/subject/) }) },
        });
      },
    },
    "run-reference-absolute": {
      title: "subjectReference as an absolute URL under the server base runs the stored ViewDefinition",
      features: ["op:sql-run"], fixtures: ["data"], readOnly: true,
      test: async ctx => {
        const absolute = `${await ctx.fns.baseUrl()}/ViewDefinition/ftsof-patients`;
        const r = await ctx.fns.get("$sql-run", { subjectReference: absolute, _format: "json" });
        // how a server resolves an absolute reference - or whether it does at all - is an implementation matter
        if (r.status === 404) ctx.unsupported(`the server does not resolve an absolute subjectReference (${absolute})`);
        ctx.match(r, {
          status: 200,
          body: ctx.is.unordered([
            { id: "ftsof-p1", gender: "male", birth_date: "1980-01-01" },
            { id: "ftsof-p2", gender: "female", birth_date: "1990-05-05" },
            { id: "ftsof-p3", gender: "female", birth_date: "2001-09-09" },
          ]),
        });
      },
    },
    "run-inline": {
      title: "[run-1] subjectResource over POST runs an inline ViewDefinition",
      features: ["op:sql-run"], fixtures: ["data"], readOnly: true,
      test: async ctx => {
        const r = await ctx.fns.post("$sql-run", {
          resourceType: "Parameters",
          parameter: [
            {
              name: "subjectResource",
              resource: {
                resourceType: "ViewDefinition", status: "active", resource: "Patient",
                where: [{ path: "id = 'ftsof-p2'" }],
                select: [{ column: [{ name: "id", path: "id" }, { name: "gender", path: "gender" }] }],
              },
            },
            { name: "_format", valueCode: "json" },
          ],
        });
        ctx.match(r, { status: 200, body: [{ id: "ftsof-p2", gender: "female" }] });
      },
    },
    "run-no-subject": {
      title: "[run-1] no subject is 400 required",
      features: ["op:sql-run"], readOnly: true,
      test: async ctx => {
        const r = await ctx.fns.get("$sql-run", { _format: "json" });
        ctx.match(r, { status: 400, body: { resourceType: "OperationOutcome", issue: ctx.is.contains({ code: "required" }) } });
      },
    },
    "run-two-subjects": {
      title: "[run-1] two subject forms at once is 400 invalid",
      features: ["op:sql-run"], fixtures: ["data"], readOnly: true,
      test: async ctx => {
        const r = await ctx.fns.get("$sql-run", {
          subjectReference: "ViewDefinition/ftsof-patients",
          subjectCanonical: "http://fhirtone.dev/sof/ViewDefinition/ftsof-patients",
        });
        ctx.match(r, { status: 400, body: { resourceType: "OperationOutcome", issue: ctx.is.contains({ code: "invalid" }) } });
      },
    },
    "run-unknown-subject": {
      title: "unresolvable subjectReference is 404 not-found naming subjectReference",
      features: ["op:sql-run"], readOnly: true,
      test: async ctx => {
        const r = await ctx.fns.get("$sql-run", { subjectReference: "ViewDefinition/ftsof-does-not-exist" });
        ctx.match(r, {
          status: 404,
          body: { resourceType: "OperationOutcome", issue: ctx.is.contains({ code: "not-found", expression: ctx.is.contains(/subject/) }) },
        });
      },
    },
    "run-not-an-artefact": {
      title: "a subject conforming to none of ViewDefinition, SQLQuery or SQLView is 422 invalid",
      features: ["op:sql-run"], readOnly: true,
      test: async ctx => {
        const r = await ctx.fns.post("$sql-run", {
          resourceType: "Parameters",
          parameter: [
            {
              name: "subjectResource",
              resource: {
                resourceType: "Library", status: "active",
                type: { coding: [{ system: "http://terminology.hl7.org/CodeSystem/library-type", code: "logic-library" }] },
              },
            },
          ],
        });
        ctx.match(r, { status: 422, body: { resourceType: "OperationOutcome", issue: ctx.is.contains({ code: "invalid" }) } });
      },
    },

    // ---------------------------------------------------------------- inline resources
    "run-resource": {
      title: "resource: the ViewDefinition runs over inline resources, not server data",
      features: ["op:sql-run"], readOnly: true,
      test: async ctx => {
        const r = await ctx.fns.post("$sql-run", {
          resourceType: "Parameters",
          parameter: [
            { name: "subjectResource", resource: { resourceType: "ViewDefinition", status: "active", resource: "Patient", select: [{ column: [{ name: "id", path: "id" }] }] } },
            { name: "resource", resource: { resourceType: "Patient", id: "inline-1" } },
            { name: "resource", resource: { resourceType: "Patient", id: "inline-2" } },
            { name: "_format", valueCode: "json" },
          ],
        });
        // exactly the two inline patients: none of the server's
        ctx.match(r, { status: 200, body: ctx.is.unordered([{ id: "inline-1" }, { id: "inline-2" }]) });
      },
    },
    "run-resource-bundle": {
      title: "[run-2] a Bundle in resource is unwrapped into its entries",
      features: ["op:sql-run"], readOnly: true,
      test: async ctx => {
        const r = await ctx.fns.post("$sql-run", {
          resourceType: "Parameters",
          parameter: [
            { name: "subjectResource", resource: { resourceType: "ViewDefinition", status: "active", resource: "Patient", select: [{ column: [{ name: "id", path: "id" }] }] } },
            {
              name: "resource",
              resource: {
                resourceType: "Bundle", type: "collection",
                entry: [
                  { resource: { resourceType: "Patient", id: "b-1" } },
                  { resource: { resourceType: "Patient", id: "b-2" } },
                ],
              },
            },
            { name: "_format", valueCode: "json" },
          ],
        });
        ctx.match(r, { status: 200, body: ctx.is.unordered([{ id: "b-1" }, { id: "b-2" }]) });
      },
    },
    "run-resource-mixed": {
      title: "[run-2] discrete and Bundle resource values are unioned; entries of another type are ignored",
      features: ["op:sql-run"], readOnly: true,
      test: async ctx => {
        const r = await ctx.fns.post("$sql-run", {
          resourceType: "Parameters",
          parameter: [
            {
              name: "subjectResource",
              resource: {
                resourceType: "ViewDefinition", status: "active", resource: "Patient",
                select: [{ column: [{ name: "id", path: "id", type: "id" }, { name: "gender", path: "gender", type: "code" }, { name: "birth_date", path: "birthDate", type: "date" }] }],
              },
            },
            { name: "resource", resource: { resourceType: "Patient", id: "pt-1", gender: "female" } },
            {
              name: "resource",
              resource: {
                resourceType: "Bundle", type: "collection",
                entry: [
                  { resource: { resourceType: "Patient", id: "pt-2", gender: "male" } },
                  { resource: { resourceType: "Observation", id: "obs-1", status: "final" } },
                ],
              },
            },
            { name: "_format", valueCode: "csv" },
          ],
        });
        ctx.match(r, {
          status: 200,
          headers: { "content-type": /text\/csv/ },
          text: /^id,gender,birth_date\r?\n/,
          body: ctx.is.unordered([
            { id: "pt-1", gender: "female", birth_date: "" },
            { id: "pt-2", gender: "male", birth_date: "" },
          ]),
        });
      },
    },

    // ---------------------------------------------------------------- request validation
    "run-resource-over-get": {
      title: "a resource-carrying parameter over GET is 400 invalid naming that parameter",
      features: ["op:sql-run"], readOnly: true,
      test: async ctx => {
        const r = await ctx.fns.get("$sql-run", { subjectResource: JSON.stringify({ resourceType: "ViewDefinition", resource: "Patient", select: [] }) });
        ctx.match(r, {
          status: 400,
          body: { resourceType: "OperationOutcome", issue: ctx.is.contains({ code: "invalid", expression: ctx.is.contains("subjectResource") }) },
        });
      },
    },
    "run-unsupported-parameter": {
      title: "a parameter the server does not support (source) is 400 not-supported naming it",
      features: ["op:sql-run"], fixtures: ["data"], readOnly: true,
      test: async ctx => {
        // source is a parameter of the guide's definition: a server citing that definition claims it (cap-4); one that
        // does not support it leaves it out of its own definition (cap-5) and rejects a request carrying it
        const def = await ctx.fns.sqlRunDefinition();
        if (def === "guide") return ctx.unsupported("the server cites the guide's $sql-run definition, so it claims to support source");
        if (def === null) return ctx.unsupported("the server's own $sql-run OperationDefinition cannot be read to see which parameters it supports");
        if (ctx.fns.list(def.parameter ?? []).some(p => ctx.fns.object(p).name === "source")) ctx.unsupported("the server declares source in its own $sql-run definition");
        const r = await ctx.fns.get("$sql-run", { subjectReference: "ViewDefinition/ftsof-patients", source: "s3://ftsof-bucket" });
        ctx.match(r, {
          status: 400,
          body: { resourceType: "OperationOutcome", issue: ctx.is.contains({ code: "not-supported", expression: ctx.is.contains("source") }) },
        });
      },
    },
    "run-body-not-parameters": {
      title: "[run-9] a POST body that is not a Parameters resource is 400 with an OperationOutcome",
      features: ["op:sql-run"], readOnly: true,
      test: async ctx => {
        const r = await ctx.fns.post("$sql-run", { resourceType: "Patient" });
        ctx.match(r, { status: 400, body: { resourceType: "OperationOutcome" } });
      },
    },

    // ---------------------------------------------------------------- errors
    "errors-have-outcome": {
      title: "[run-9] a 422 (bad FHIRPath) carries an OperationOutcome",
      features: ["op:sql-run"], readOnly: true,
      test: async ctx => {
        const r = await ctx.fns.post("$sql-run", {
          resourceType: "Parameters",
          parameter: [
            { name: "subjectResource", resource: { resourceType: "ViewDefinition", status: "active", resource: "Patient", select: [{ column: [{ name: "x", path: "name.(((" }] }] } },
            { name: "resource", resource: { resourceType: "Patient", id: "x" } },
          ],
        });
        ctx.match(r, { status: ctx.is.OneOf(400, 422), body: { resourceType: "OperationOutcome" } });
      },
    },
    "run-sql-syntax-error": {
      title: "[run-9] an SQL syntax error in a conformant SQLQuery is 422 invalid",
      features: ["op:sql-run"], fixtures: ["data"], readOnly: true,
      test: async ctx => {
        const r = await ctx.fns.post("$sql-run", {
          resourceType: "Parameters",
          parameter: [
            {
              name: "subjectResource",
              resource: ctx.fns.sqlQuery("SELEC nonsense FROM pts", [{ resource: "http://fhirtone.dev/sof/ViewDefinition/ftsof-patients", label: "pts" }]),
            },
          ],
        });
        ctx.match(r, { status: 422, body: { resourceType: "OperationOutcome", issue: ctx.is.contains({ code: "invalid" }) } });
      },
    },
  },
});
