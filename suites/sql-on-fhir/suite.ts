// SQL on FHIR v2 — the API: $sql-run and $sql-export (https://build.fhir.org/ig/HL7/sql-on-fhir/operations.html),
// plus the shared ViewDefinition engine tests run through $sql-run with inline resources.
//
// Anchors in titles are the spec's own requirement ids: [run-4], [com-10], [exp-6], [cap-2] …
// Data: data/sof.ndjson — 3 patients, 4 observations, a Group, two ViewDefinitions and two SQLQuery Libraries,
// all ids starting "ftsof-", so the views only see our rows even on a server full of other data.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { cases, defineSuite, type TestCtx } from "fhirtone";
import { ids, json, list, ndjson, object, rows, string, type Row } from "./json";

const U = "http://fhirtone.dev/sof";
const VD = "ViewDefinition/ftsof-patients";
const P = (parameter: unknown[]) => ({ resourceType: "Parameters", parameter });

/** GET $sql-run with query parameters (repeated keys allowed). Raw response, body as text. */
async function run(ctx: TestCtx, q: [string, string][], headers: Record<string, string> = {}) {
  const r = await ctx.server.fetch(`$sql-run?${new URLSearchParams(q)}`, { headers: { accept: "*/*", ...headers } });
  return { status: r.status, headers: r.headers, text: await r.text() };
}
/** POST $sql-run with a Parameters body. */
async function runPost(ctx: TestCtx, parameter: unknown[], headers: Record<string, string> = {}) {
  const r = await ctx.server.fetch("$sql-run", { method: "POST", body: JSON.stringify(P(parameter)), headers: { accept: "*/*", ...headers } });
  return { status: r.status, headers: r.headers, text: await r.text() };
}

// ------------------------------------------------------------------ engine tests (shared JSON test suite)

function engineCase(t: Row) {
  if (t.expectError !== undefined && typeof t.expectError !== "boolean") throw new Error("Expected boolean expectError");
  return {
    title: string(t.title), tags: list(t.tags ?? []).map(string), view: object(t.view),
    expect: rows(t.expect ?? []), expectColumns: t.expectColumns === undefined ? undefined : list(t.expectColumns).map(string),
    expectError: t.expectError,
  };
}
const engineDir = join(import.meta.dir, "engine");
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const engineRows = readdirSync(engineDir).filter(f => f.endsWith(".json")).sort().flatMap(f => {
  const file = object(json(readFileSync(join(engineDir, f), "utf8")));
  const group = string(file.title), resources = rows(file.resources);
  return rows(file.tests).map(engineCase).map(t => ({ id: `${f.replace(/\.json$/, "")}.${slug(t.title)}`, group, resources, t }));
});

/** Rows compared as sets: order is not part of the result (the shared runner sorts too). */
const canon = (rows: Row[]) => rows.map(r => JSON.stringify(Object.fromEntries(Object.entries(r).sort(([a], [b]) => a.localeCompare(b))))).sort();

export default defineSuite({
  title: "SQL on FHIR v2 — $sql-run / $sql-export",
  version: "1.0.0",
  spec: { canonical: "http://hl7.org/fhir/uv/sql-on-fhir", version: "3.0.0-ballot" },
  config: { safe: [/\/\$sql-run(\?|$)/] }, // $sql-run is a safe operation even over POST

  fixtures: {
    data: { title: "ftsof-* patients, observations, group, views, libraries", import: ["data/sof.ndjson"] },
  },

  tests: {
    // ---------------------------------------------------------------- CapabilityStatement
    "cap-run": {
      title: "[cap-2] CapabilityStatement declares $sql-run at system level",
      readOnly: true,
      test: async ctx => {
        const r = await ctx.server.capabilities();
        ctx.match(r, { status: 200, body: { rest: ctx.is.contains({ operation: ctx.is.contains({ name: /^\$?sql-run$/, definition: ctx.is.String }) }) } });
      },
    },
    "cap-export": {
      title: "[cap-2] CapabilityStatement declares $sql-export at system level",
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

    // ---------------------------------------------------------------- $sql-run: naming the subject
    "run-reference": {
      title: "[run-1] subjectReference over GET runs a stored ViewDefinition",
      features: ["op:sql-run"], fixtures: ["data"], readOnly: true,
      test: async ctx => {
        const r = await run(ctx, [["subjectReference", VD], ["_format", "json"]]);
        ctx.match(r, { status: 200, headers: { "content-type": /application\/json/ } });
        ctx.expect(ids(json(r.text))).toEqual(["ftsof-p1", "ftsof-p2", "ftsof-p3"]);
      },
    },
    "run-canonical": {
      title: "[run-1] subjectCanonical over GET runs a stored ViewDefinition",
      features: ["op:sql-run"], fixtures: ["data"], readOnly: true,
      test: async ctx => {
        const r = await run(ctx, [["subjectCanonical", `${U}/ViewDefinition/ftsof-patients`], ["_format", "json"]]);
        ctx.match(r, { status: 200 });
        ctx.expect(json(r.text)).toHaveLength(3);
      },
    },
    "run-inline": {
      title: "[run-1] subjectResource over POST runs an inline ViewDefinition",
      features: ["op:sql-run"], fixtures: ["data"], readOnly: true,
      test: async ctx => {
        const view = { resourceType: "ViewDefinition", status: "active", resource: "Patient", where: [{ path: "id = 'ftsof-p2'" }], select: [{ column: [{ name: "id", path: "id" }, { name: "gender", path: "gender" }] }] };
        const r = await runPost(ctx, [{ name: "subjectResource", resource: view }, { name: "_format", valueCode: "json" }]);
        ctx.match(json(r.text), [{ id: "ftsof-p2", gender: "female" }]);
        ctx.expect(r.status).toBe(200);
      },
    },
    "run-no-subject": {
      title: "[run-1] no subject is 400 required",
      features: ["op:sql-run"], readOnly: true,
      test: async ctx => {
        const r = await run(ctx, [["_format", "json"]]);
        ctx.match({ status: r.status, body: json(r.text) }, { status: 400, body: { resourceType: "OperationOutcome", issue: ctx.is.contains({ code: "required" }) } });
      },
    },
    "run-two-subjects": {
      title: "[run-1] two subject forms at once is 400 invalid",
      features: ["op:sql-run"], fixtures: ["data"], readOnly: true,
      test: async ctx => {
        const r = await run(ctx, [["subjectReference", VD], ["subjectCanonical", `${U}/ViewDefinition/ftsof-patients`]]);
        ctx.match({ status: r.status, body: json(r.text) }, { status: 400, body: { issue: ctx.is.contains({ code: "invalid" }) } });
      },
    },
    "run-unknown-subject": {
      title: "unresolvable subjectReference is 404 not-found naming subjectReference",
      features: ["op:sql-run"], readOnly: true,
      test: async ctx => {
        const r = await run(ctx, [["subjectReference", "ViewDefinition/ftsof-does-not-exist"]]);
        ctx.match({ status: r.status, body: json(r.text) }, { status: 404, body: { issue: ctx.is.contains({ code: "not-found", expression: ctx.is.contains(/subject/) }) } });
      },
    },
    "run-resource-over-get": {
      title: "a resource-carrying parameter over GET is 400",
      features: ["op:sql-run"], readOnly: true,
      test: async ctx => {
        const r = await run(ctx, [["subjectResource", JSON.stringify({ resourceType: "ViewDefinition", resource: "Patient", select: [] })]]);
        ctx.expect(r.status).toBe(400);
      },
    },

    // ---------------------------------------------------------------- $sql-run: SQLQuery
    "run-sqlquery": {
      title: "a SQLQuery Library runs over its ViewDefinition dependency",
      features: ["op:sql-run"], fixtures: ["data"], readOnly: true,
      test: async ctx => {
        const r = await run(ctx, [["subjectReference", "Library/ftsof-count"], ["_format", "json"]]);
        ctx.match({ status: r.status, body: json(r.text) }, { status: 200, body: [{ gender: "female", n: 2 }, { gender: "male", n: 1 }] });
      },
    },
    "run-sqlquery-params": {
      title: "parameters bind by name to Library.parameter",
      features: ["op:sql-run"], fixtures: ["data"], readOnly: true,
      test: async ctx => {
        const r = await runPost(ctx, [
          { name: "subjectReference", valueReference: { reference: "Library/ftsof-by-gender" } },
          { name: "parameters", resource: P([{ name: "gender", valueString: "female" }]) },
          { name: "_format", valueCode: "json" },
        ]);
        ctx.match({ status: r.status, body: json(r.text) }, { status: 200, body: [{ id: "ftsof-p2" }, { id: "ftsof-p3" }] });
      },
    },
    "run-params-on-view": {
      title: "parameters with a ViewDefinition subject is 400 invalid naming parameters",
      features: ["op:sql-run"], fixtures: ["data"], readOnly: true,
      test: async ctx => {
        const r = await runPost(ctx, [
          { name: "subjectReference", valueReference: { reference: VD } },
          { name: "parameters", resource: P([{ name: "x", valueString: "y" }]) },
        ]);
        ctx.match({ status: r.status, body: json(r.text) }, { status: 400, body: { issue: ctx.is.contains({ code: "invalid", expression: ctx.is.contains("parameters") }) } });
      },
    },
    "run-resource-on-sql": {
      title: "resource with a SQLQuery subject is 400 invalid naming resource",
      features: ["op:sql-run"], fixtures: ["data"], readOnly: true,
      test: async ctx => {
        const r = await runPost(ctx, [
          { name: "subjectReference", valueReference: { reference: "Library/ftsof-count" } },
          { name: "resource", resource: { resourceType: "Patient", id: "x" } },
        ]);
        ctx.match({ status: r.status, body: json(r.text) }, { status: 400, body: { issue: ctx.is.contains({ code: "invalid", expression: ctx.is.contains("resource") }) } });
      },
    },

    // ---------------------------------------------------------------- $sql-run: inline resources
    "run-resource": {
      title: "resource: the ViewDefinition runs over inline resources, not server data",
      features: ["op:sql-run"], readOnly: true,
      test: async ctx => {
        const view = { resourceType: "ViewDefinition", status: "active", resource: "Patient", select: [{ column: [{ name: "id", path: "id" }] }] };
        const r = await runPost(ctx, [
          { name: "subjectResource", resource: view },
          { name: "resource", resource: { resourceType: "Patient", id: "inline-1" } },
          { name: "resource", resource: { resourceType: "Patient", id: "inline-2" } },
          { name: "_format", valueCode: "json" },
        ]);
        ctx.match({ status: r.status, body: json(r.text) }, { status: 200, body: { $length: 2 } });
      },
    },
    "run-resource-bundle": {
      title: "[run-2] a Bundle in resource is unwrapped into its entries",
      features: ["op:sql-run"], readOnly: true,
      test: async ctx => {
        const view = { resourceType: "ViewDefinition", status: "active", resource: "Patient", select: [{ column: [{ name: "id", path: "id" }] }] };
        const bundle = { resourceType: "Bundle", type: "collection", entry: [{ resource: { resourceType: "Patient", id: "b-1" } }, { resource: { resourceType: "Patient", id: "b-2" } }] };
        const r = await runPost(ctx, [{ name: "subjectResource", resource: view }, { name: "resource", resource: bundle }, { name: "_format", valueCode: "json" }]);
        ctx.expect(r.status).toBe(200);
        ctx.expect(ids(json(r.text))).toEqual(["b-1", "b-2"]);
      },
    },

    // ---------------------------------------------------------------- $sql-run: formats
    "format-default": {
      title: "[run-4] [com-3] no _format and no Accept → ndjson",
      features: ["op:sql-run"], fixtures: ["data"], readOnly: true,
      test: async ctx => {
        const r = await run(ctx, [["subjectReference", VD]], { accept: "" });
        ctx.match(r, { status: 200, headers: { "content-type": /application\/x-ndjson/ } });
        ctx.expect(ndjson(r.text)).toHaveLength(3);
      },
    },
    ...cases("format", [
      { id: "json", ct: /application\/json/, check: (t: string) => rows(json(t)).length === 3 },
      { id: "ndjson", ct: /application\/x-ndjson/, check: (t: string) => ndjson(t).length === 3 },
      { id: "csv", ct: /text\/csv/, check: (t: string) => t.trim().split(/\r?\n/).length === 4 && /^id,gender,birth_date$/.test(t.split(/\r?\n/)[0]) },
    ], {
      title: r => `[com-1] _format=${r.id} returns ${r.id} with its media type`,
      features: ["op:sql-run"], fixtures: ["data"], readOnly: true,
      test: r => async ctx => {
        const res = await run(ctx, [["subjectReference", VD], ["_format", r.id]]);
        ctx.match(res, { status: 200, headers: { "content-type": r.ct } });
        ctx.expect(r.check(res.text), `body:\n${res.text.slice(0, 500)}`).toBe(true);
      },
    }),
    "format-csv-no-header": {
      title: "header=false drops the CSV header row",
      features: ["op:sql-run"], fixtures: ["data"], readOnly: true,
      test: async ctx => {
        const r = await run(ctx, [["subjectReference", VD], ["_format", "csv"], ["header", "false"]]);
        ctx.expect(r.status).toBe(200);
        ctx.expect(r.text.trim().split(/\r?\n/)).toHaveLength(3);
      },
    },
    "format-wins-over-accept": {
      title: "[run-5] [com-2] _format takes precedence over Accept",
      features: ["op:sql-run"], fixtures: ["data"], readOnly: true,
      test: async ctx => {
        const r = await run(ctx, [["subjectReference", VD], ["_format", "json"]], { accept: "text/csv" });
        ctx.match(r, { status: 200, headers: { "content-type": /application\/json/ } });
      },
    },
    "format-unknown": {
      title: "[com-1] an unsupported _format is 400 with OperationOutcome naming _format",
      features: ["op:sql-run"], fixtures: ["data"], readOnly: true,
      test: async ctx => {
        const r = await run(ctx, [["subjectReference", VD], ["_format", "xlsx-ftsof"]]);
        ctx.match({ status: r.status, body: json(r.text) }, { status: 400, body: { resourceType: "OperationOutcome", issue: ctx.is.contains({ expression: ctx.is.contains("_format") }) } });
      },
    },
    "format-fhir": {
      title: "[fhir-format] _format=fhir returns Parameters with one row per result row, typed values",
      features: ["op:sql-run"], fixtures: ["data"], readOnly: true,
      test: async ctx => {
        const r = await run(ctx, [["subjectReference", VD], ["_format", "fhir"]]);
        if (r.status === 400) ctx.unsupported("_format=fhir is optional (MAY) and this server rejects it");
        ctx.match({ status: r.status, body: json(r.text) }, {
          status: 200,
          body: { resourceType: "Parameters", parameter: { $length: 3, $every: { name: "row", part: ctx.is.contains({ name: "birth_date", valueDate: ctx.is.Date }) } } },
        });
      },
    },
    "format-binary-envelope": {
      title: "[content-negotiation] Accept: application/fhir+json wraps the payload in a Binary (or 406)",
      features: ["op:sql-run"], fixtures: ["data"], readOnly: true,
      test: async ctx => {
        const r = await run(ctx, [["subjectReference", VD], ["_format", "csv"]], { accept: "application/fhir+json" });
        if (r.status === 406) return;
        const b = object(json(r.text));
        ctx.match({ status: r.status, body: b }, { status: 200, body: { resourceType: "Binary", contentType: /text\/csv/, data: ctx.is.String } });
        ctx.expect(atob(string(b.data)).split(/\r?\n/)[0]).toBe("id,gender,birth_date");
      },
    },

    // ---------------------------------------------------------------- $sql-run: filters and limit
    "filter-patient": {
      title: "[com-9] patient keeps only that patient's compartment",
      features: ["op:sql-run"], fixtures: ["data"], readOnly: true,
      test: async ctx => {
        const r = await run(ctx, [["subjectReference", "ViewDefinition/ftsof-obs"], ["patient", "Patient/ftsof-p2"], ["_format", "json"]]);
        ctx.expect(r.status).toBe(200);
        ctx.expect(ids(json(r.text))).toEqual(["ftsof-o2", "ftsof-o3"]);
      },
    },
    "filter-two-patients": {
      title: "[com-9] patient repeated over GET names several patients",
      features: ["op:sql-run"], fixtures: ["data"], readOnly: true,
      test: async ctx => {
        const r = await run(ctx, [["subjectReference", "ViewDefinition/ftsof-obs"], ["patient", "Patient/ftsof-p1"], ["patient", "Patient/ftsof-p3"], ["_format", "json"]]);
        ctx.expect(ids(json(r.text))).toEqual(["ftsof-o1", "ftsof-o4"]);
      },
    },
    "filter-patient-unknown": {
      title: "[com-10] [com-16] unknown patient is 400 not-found naming patient",
      features: ["op:sql-run"], fixtures: ["data"], readOnly: true,
      test: async ctx => {
        const r = await run(ctx, [["subjectReference", VD], ["patient", "Patient/ftsof-nobody"]]);
        ctx.match({ status: r.status, body: json(r.text) }, { status: 400, body: { issue: ctx.is.contains({ code: "not-found", expression: ctx.is.contains("patient") }) } });
      },
    },
    "filter-group": {
      title: "[com-11] group keeps only resources of its members",
      features: ["op:sql-run"], fixtures: ["data"], readOnly: true,
      test: async ctx => {
        const r = await run(ctx, [["subjectReference", "ViewDefinition/ftsof-obs"], ["group", "Group/ftsof-g1"], ["_format", "json"]]);
        ctx.expect(ids(json(r.text))).toEqual(["ftsof-o2", "ftsof-o3"]);
      },
    },
    "filter-group-unknown": {
      title: "[com-12] [com-16] unknown group is 400 not-found naming group",
      features: ["op:sql-run"], fixtures: ["data"], readOnly: true,
      test: async ctx => {
        const r = await run(ctx, [["subjectReference", VD], ["group", "Group/ftsof-nogroup"]]);
        ctx.match({ status: r.status, body: json(r.text) }, { status: 400, body: { issue: ctx.is.contains({ code: "not-found", expression: ctx.is.contains("group") }) } });
      },
    },
    "filter-since": {
      title: "[since-filter] _since drops resources last updated before it",
      features: ["op:sql-run"], fixtures: ["data"], readOnly: true,
      test: async ctx => {
        const r = await run(ctx, [["subjectReference", VD], ["_since", "2022-01-01T00:00:00Z"], ["_format", "json"]]);
        ctx.expect(ids(json(r.text))).toEqual(["ftsof-p2", "ftsof-p3"]);
      },
    },
    "unknown-subject-and-patient": {
      title: "[filter-resolution-errors] unknown subject + unknown patient → 404 reporting both",
      features: ["op:sql-run"], readOnly: true,
      test: async ctx => {
        const r = await run(ctx, [["subjectReference", "ViewDefinition/ftsof-nope"], ["patient", "Patient/ftsof-nobody"]]);
        ctx.match({ status: r.status, body: json(r.text) }, {
          status: 404,
          body: { issue: ctx.is.every({ expression: ctx.is.Array }) },
        });
        ctx.expect(list(object(json(r.text)).issue).length).toBeGreaterThanOrEqual(2);
      },
    },
    "limit": {
      title: "[row-limit] _limit caps the rows returned",
      features: ["op:sql-run"], fixtures: ["data"], readOnly: true,
      test: async ctx => {
        const r = await run(ctx, [["subjectReference", VD], ["_limit", "2"], ["_format", "json"]]);
        ctx.match({ status: r.status, body: json(r.text) }, { status: 200, body: { $length: 2 } });
      },
    },
    "errors-have-outcome": {
      title: "[run-9] a 422 (bad FHIRPath) carries an OperationOutcome",
      features: ["op:sql-run"], readOnly: true,
      test: async ctx => {
        const view = { resourceType: "ViewDefinition", status: "active", resource: "Patient", select: [{ column: [{ name: "x", path: "name.(((" }] }] };
        const r = await runPost(ctx, [{ name: "subjectResource", resource: view }, { name: "resource", resource: { resourceType: "Patient", id: "x" } }]);
        ctx.match({ status: r.status, body: json(r.text) }, { status: ctx.is.OneOf(400, 422), body: { resourceType: "OperationOutcome" } });
      },
    },

    // ---------------------------------------------------------------- $sql-export
    "export-flow": {
      title: "[exp-1] kick-off 202 + Content-Location → poll → 303 → manifest → download",
      features: ["op:sql-export"], fixtures: ["data"],
      timeoutMs: 60_000,
      test: async ctx => {
        const outputs = await exportJob(ctx, [subject("patients", VD), { name: "_format", valueCode: "csv" }]);
        ctx.expect(outputs).toHaveLength(1);
        const loc = outputPart(outputs[0], "location", "valueUri");
        const file = await ctx.server.fetch(loc, { headers: { accept: "*/*" } });
        ctx.match(file, { status: 200, headers: { "content-type": /text\/csv/ } });
        ctx.expect((await file.text()).trim().split(/\r?\n/)[0]).toBe("id,gender,birth_date");
      },
    },
    "export-default-ndjson": {
      title: "[exp-6] [com-4] no _format → ndjson files, irrespective of Accept",
      features: ["op:sql-export"], fixtures: ["data"],
      timeoutMs: 60_000,
      test: async ctx => {
        const outputs = await exportJob(ctx, [subject("patients", VD)], { accept: "text/csv, application/fhir+json" });
        const loc = outputPart(outputs[0], "location", "valueUri");
        const file = await ctx.server.fetch(loc, { headers: { accept: "*/*" } });
        ctx.expect(ndjson(await file.text())).toHaveLength(3);
      },
    },
    "export-names": {
      title: "[exp-10] [exp-13] output name is the subject's name; names unique across the job",
      features: ["op:sql-export"], fixtures: ["data"],
      timeoutMs: 60_000,
      test: async ctx => {
        const outputs = await exportJob(ctx, [subject("pts_a", VD), subject("counts", "Library/ftsof-count")]);
        const names = outputs.map(o => outputPart(o, "name", "valueString")).sort();
        ctx.expect(names).toEqual(["counts", "pts_a"]);
      },
    },
    "export-filter": {
      title: "[exp-2] filters apply to every subject of the job",
      features: ["op:sql-export"], fixtures: ["data"],
      timeoutMs: 60_000,
      test: async ctx => {
        const outputs = await exportJob(ctx, [subject("obs", "ViewDefinition/ftsof-obs"), { name: "patient", valueReference: { reference: "Patient/ftsof-p2" } }]);
        const loc = outputPart(outputs[0], "location", "valueUri");
        const rows = ndjson(await (await ctx.server.fetch(loc, { headers: { accept: "*/*" } })).text());
        ctx.expect(ids(rows)).toEqual(["ftsof-o2", "ftsof-o3"]);
      },
    },
    "export-no-prefer": {
      title: "missing Prefer: respond-async is 400",
      features: ["op:sql-export"], fixtures: ["data"],
      test: async ctx => {
        const r = await ctx.server.fetch("$sql-export", { method: "POST", body: JSON.stringify(P([subject("x", VD)])) });
        ctx.match(r, { status: 400, body: { resourceType: "OperationOutcome" } });
      },
    },
    "export-get": {
      title: "GET on $sql-export is 400 (it creates a job)",
      features: ["op:sql-export"], readOnly: true,
      test: async ctx => {
        const r = await ctx.server.fetch(`$sql-export?subjectReference=${VD}`, { headers: { prefer: "respond-async" } });
        ctx.expect(r.status).toBe(400);
      },
    },
    "export-fhir-format": {
      title: "[output-formats] _format=fhir on $sql-export is 400",
      features: ["op:sql-export"], fixtures: ["data"],
      test: async ctx => {
        const r = await ctx.server.fetch("$sql-export", { method: "POST", headers: { prefer: "respond-async" }, body: JSON.stringify(P([subject("x", VD), { name: "_format", valueCode: "fhir" }])) });
        ctx.expect(r.status).toBe(400);
      },
    },
    "export-limit": {
      title: "[parameter-asymmetries] _limit on $sql-export is 400",
      features: ["op:sql-export"], fixtures: ["data"],
      test: async ctx => {
        const r = await ctx.server.fetch("$sql-export", { method: "POST", headers: { prefer: "respond-async" }, body: JSON.stringify(P([subject("x", VD), { name: "_limit", valueInteger: 1 }])) });
        ctx.expect(r.status).toBe(400);
      },
    },
    "export-unknown-subject": {
      title: "[exp-17] unresolvable subject is rejected at kick-off with 404, never later",
      features: ["op:sql-export"],
      test: async ctx => {
        const r = await ctx.server.fetch("$sql-export", { method: "POST", headers: { prefer: "respond-async" }, body: JSON.stringify(P([subject("x", "ViewDefinition/ftsof-nope")])) });
        ctx.match(r, { status: 404, body: { resourceType: "OperationOutcome" } });
      },
    },
    "export-cancel": {
      title: "[exp-22] DELETE on the status URL cancels; later polls are 404",
      features: ["op:sql-export"], fixtures: ["data"],
      test: async ctx => {
        const k = await ctx.server.fetch("$sql-export", { method: "POST", headers: { prefer: "respond-async" }, body: JSON.stringify(P([subject("x", VD)])) });
        ctx.match(k, { status: 202, headers: { "content-location": ctx.is.String } });
        const status = string(k.headers.get("content-location"));
        const d = await ctx.server.fetch(status, { method: "DELETE" });
        ctx.expect([200, 202, 204]).toContain(d.status);
        ctx.match(await ctx.server.fetch(status), { status: 404 });
      },
    },

    // ---------------------------------------------------------------- the ViewDefinition engine, through $sql-run
    ...cases("engine", engineRows, {
      title: r => `${r.group}: ${r.t.title}`,
      tags: r => ["engine", ...r.t.tags],
      features: ["op:sql-run"],
      readOnly: true,
      test: r => async ctx => {
        const view = { resourceType: "ViewDefinition", status: "active", ...r.t.view };
        const res = await runPost(ctx, [
          { name: "subjectResource", resource: view },
          ...r.resources.map(x => ({ name: "resource", resource: x })),
          { name: "_format", valueCode: "json" },
        ]);
        if (r.t.expectError) {
          ctx.expect([400, 422], `expected an error, got ${res.status}: ${res.text.slice(0, 300)}`).toContain(res.status);
          return;
        }
        ctx.expect(res.status, res.text.slice(0, 500)).toBe(200);
        const actual = rows(json(res.text));
        if (r.t.expectColumns) {
          // column order is only defined for formats with a header: check it on CSV
          const csv = await runPost(ctx, [{ name: "subjectResource", resource: view }, ...r.resources.map(x => ({ name: "resource", resource: x })), { name: "_format", valueCode: "csv" }]);
          ctx.expect(csv.text.split(/\r?\n/)[0].split(","), "CSV header").toEqual(r.t.expectColumns);
        }
        ctx.expect(canon(actual)).toEqual(canon(r.t.expect));
      },
    }),
  },
});

// ------------------------------------------------------------------ $sql-export helpers

function subject(name: string, ref: string) {
  return { name: "subject", part: [{ name: "name", valueString: name }, { name: "subjectReference", valueReference: { reference: ref } }] };
}

function outputPart(output: Row | undefined, part: string, field: string) {
  const p = rows(output?.part).find(p => p.name === part);
  return string(p?.[field]);
}

/** Kick off, poll until 303, follow to the manifest. Returns its output parameters. */
async function exportJob(ctx: TestCtx, parameter: unknown[], headers: Record<string, string> = {}) {
  const k = await ctx.server.fetch("$sql-export", { method: "POST", headers: { prefer: "respond-async", ...headers }, body: JSON.stringify(P(parameter)) });
  ctx.match(k, { status: 202, headers: { "content-location": ctx.is.String } });
  const status = string(k.headers.get("content-location"));
  const done = await ctx.eventually(async () => {
    const s = await ctx.server.fetch(status, { redirect: "manual" });
    if (s.status === 202) throw new Error("still 202");
    return s;
  }, { timeoutMs: 50_000, everyMs: 300 });
  ctx.match(done, { status: 303, headers: { location: ctx.is.String } });
  const m = await ctx.server.request("GET", string(done.headers.get("location")));
  ctx.match(m, { status: 200, body: { resourceType: "Parameters", parameter: ctx.is.contains({ name: "status", valueCode: "completed" }) } });
  return rows(object(ctx.ok(m)).parameter).filter(p => p.name === "output");
}
