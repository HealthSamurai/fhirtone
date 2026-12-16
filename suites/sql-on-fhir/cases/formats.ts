// SQL on FHIR v2 — $sql-run output formats (operations-common.html#output-formats): the default, _format against
// Accept, the CSV header, the Binary envelope, _format=fhir with the SQL to FHIR type mapping, and _limit.
// Ported in part from sql-on-fhir.js tests/server/sqlRun.test.js (John Grimes, MIT).
//
// Data: data/sof.ndjson — patients, observations, groups, ViewDefinitions and SQLQuery/SQLView Libraries, all ids
// "ftsof-", so the views only see our rows even on a server full of other data.
import { suite } from "../suite";
import { VD, sqlQuery } from "../lib";

export default suite.defineCase({
  title: "$sql-run: output formats",
  spec: "operations-common.html#output-formats",
  config: { safe: [/\/\$sql-run(\?|$)/] }, // $sql-run is a safe operation even over POST

  fixtures: {
    data: { title: "ftsof-* patients, observations, groups, views, libraries", import: ["data/sof.ndjson"] },
  },

  tests: {
    // ---------------------------------------------------------------- format selection
    "format-default": {
      title: "[run-4] [com-3] no _format and no Accept → ndjson",
      features: ["op:sql-run"], fixtures: ["data"], readOnly: true,
      test: async ctx => {
        const r = await ctx.fns.get("$sql-run", { subjectReference: VD }, { accept: "" });
        ctx.match(r, { status: 200, headers: { "content-type": /application\/x-ndjson/ } });
        ctx.expect(ctx.fns.ndjson(r.text)).toHaveLength(3);
      },
    },
    "format.json": {
      title: "[com-1] _format=json returns json with its media type",
      features: ["op:sql-run"], fixtures: ["data"], readOnly: true,
      test: async ctx => {
        const res = await ctx.fns.get("$sql-run", { subjectReference: VD, _format: "json" });
        ctx.match(res, { status: 200, headers: { "content-type": /application\/json/ } });
        ctx.expect(ctx.fns.rows(ctx.fns.json(res.text)), `body:\n${res.text.slice(0, 500)}`).toHaveLength(3);
      },
    },
    "format.ndjson": {
      title: "[com-1] _format=ndjson returns ndjson with its media type",
      features: ["op:sql-run"], fixtures: ["data"], readOnly: true,
      test: async ctx => {
        const res = await ctx.fns.get("$sql-run", { subjectReference: VD, _format: "ndjson" });
        ctx.match(res, { status: 200, headers: { "content-type": /application\/x-ndjson/ } });
        ctx.expect(ctx.fns.ndjson(res.text), `body:\n${res.text.slice(0, 500)}`).toHaveLength(3);
      },
    },
    "format.csv": {
      title: "[com-1] _format=csv returns csv with its media type",
      features: ["op:sql-run"], fixtures: ["data"], readOnly: true,
      test: async ctx => {
        const res = await ctx.fns.get("$sql-run", { subjectReference: VD, _format: "csv" });
        ctx.match(res, { status: 200, headers: { "content-type": /text\/csv/ } });
        const lines = res.text.trim().split(/\r?\n/);
        ctx.expect(lines, `body:\n${res.text.slice(0, 500)}`).toHaveLength(4);
        ctx.expect(lines[0]).toBe("id,gender,birth_date");
      },
    },
    "format-accept": {
      title: "[com-3] [com-5] without _format, Accept: text/csv selects csv",
      features: ["op:sql-run"], fixtures: ["data"], readOnly: true,
      test: async ctx => {
        const r = await ctx.fns.get("$sql-run", { subjectReference: VD }, { accept: "text/csv" });
        // honouring Accept is a MAY: a server that does not answers in the default format, ndjson
        if (r.status === 200 && /application\/x-ndjson/.test(r.headers.get("content-type") ?? "")) ctx.unsupported("the server does not derive the format from Accept (MAY)");
        ctx.match(r, { status: 200, headers: { "content-type": /text\/csv/ } });
        const lines = r.text.trim().split(/\r?\n/);
        ctx.expect(lines[0]).toBe("id,gender,birth_date");
        ctx.expect(lines).toHaveLength(4);
      },
    },
    "format-wins-over-accept": {
      title: "[run-5] [com-2] _format takes precedence over Accept",
      features: ["op:sql-run"], fixtures: ["data"], readOnly: true,
      test: async ctx => {
        const r = await ctx.fns.get("$sql-run", { subjectReference: VD, _format: "json" }, { accept: "text/csv" });
        ctx.match(r, { status: 200, headers: { "content-type": /application\/json/ } });
      },
    },
    "format-unknown": {
      title: "[com-1] an unsupported _format is 400 with OperationOutcome naming _format",
      features: ["op:sql-run"], fixtures: ["data"], readOnly: true,
      test: async ctx => {
        const r = await ctx.fns.get("$sql-run", { subjectReference: VD, _format: "xlsx-ftsof" });
        ctx.match({ status: r.status, body: ctx.fns.json(r.text) }, { status: 400, body: { resourceType: "OperationOutcome", issue: ctx.is.contains({ expression: ctx.is.contains("_format") }) } });
      },
    },
    "format-parquet-not-supported": {
      title: "[com-1] a known but unsupported format (parquet) is 400 not-supported naming _format",
      features: ["op:sql-run"], fixtures: ["data"], readOnly: true,
      test: async ctx => {
        const r = await ctx.fns.get("$sql-run", { subjectReference: VD, _format: "parquet" });
        if (r.status === 200) ctx.unsupported("the server supports parquet (MAY)");
        ctx.match(ctx.fns.reply(r), { status: 400, body: { resourceType: "OperationOutcome", issue: ctx.is.contains({ code: "not-supported", expression: ctx.is.contains("_format") }) } });
      },
    },

    // ---------------------------------------------------------------- csv
    "format-csv-no-header": {
      title: "header=false drops the CSV header row",
      features: ["op:sql-run"], fixtures: ["data"], readOnly: true,
      test: async ctx => {
        const r = await ctx.fns.get("$sql-run", { subjectReference: VD, _format: "csv", header: "false" });
        ctx.expect(r.status).toBe(200);
        ctx.expect(r.text.trim().split(/\r?\n/)).toHaveLength(3);
      },
    },
    "format-csv-union-columns": {
      title: "a unionAll view gives one column set: csv header id,family and two fields per row",
      features: ["op:sql-run"], fixtures: ["data"], readOnly: true,
      data: {
        view: {
          resourceType: "ViewDefinition", status: "active", resource: "Patient",
          where: [{ path: "id.startsWith('ftsof-')" }],
          select: [
            { column: [{ name: "id", path: "id", type: "id" }] },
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
        const r = await ctx.fns.post("$sql-run", { resourceType: "Parameters", parameter: [{ name: "subjectResource", resource: ctx.test.data.view }, { name: "_format", valueCode: "csv" }] });
        ctx.match(r, { status: 200, headers: { "content-type": /text\/csv/ } });
        const [header, ...body] = ctx.fns.csvRows(r.text);
        ctx.expect(header).toEqual(["id", "family"]);
        ctx.expect(body.map(f => f.join(",")).sort()).toEqual([
          "ftsof-p1,Alpha",
          "ftsof-p1,Delta",
          "ftsof-p2,Beta",
          "ftsof-p3,Gamma",
        ]);
      },
    },

    // ---------------------------------------------------------------- representation: raw payload or Binary envelope
    "format-binary-envelope": {
      title: "[com-6] [content-negotiation] Accept: application/fhir+json wraps the payload in a Binary served as application/fhir+json, or is 406 with an OperationOutcome",
      features: ["op:sql-run"], fixtures: ["data"], readOnly: true,
      test: async ctx => {
        const r = await ctx.fns.get("$sql-run", { subjectReference: VD, _format: "csv" }, { accept: "application/fhir+json" });
        if (r.status === 406) {
          ctx.match(ctx.fns.reply(r), { status: 406, body: { resourceType: "OperationOutcome", issue: ctx.is.contains({ code: "not-supported" }) } });
          return;
        }
        ctx.match(r, { status: 200, headers: { "content-type": /application\/fhir\+json/ } });
        const b = ctx.fns.object(ctx.fns.json(r.text));
        ctx.match(b, { resourceType: "Binary", contentType: /^text\/csv/, data: ctx.is.String });
        ctx.expect(Buffer.from(ctx.fns.string(b.data), "base64").toString("utf8").split(/\r?\n/)[0]).toBe("id,gender,birth_date");
      },
    },
    "format-xml-envelope-406": {
      title: "[com-6] Accept: application/fhir+xml on a server without XML is 406 not-supported",
      features: ["op:sql-run"], fixtures: ["data"], readOnly: true,
      test: async ctx => {
        const cs = ctx.fns.object(ctx.ok(await ctx.server.capabilities()));
        if (Array.isArray(cs.format) && cs.format.some(f => /xml/.test(String(f)))) ctx.unsupported("the server declares an XML format");
        const r = await ctx.fns.get("$sql-run", { subjectReference: VD, _format: "csv" }, { accept: "application/fhir+xml" });
        ctx.match(ctx.fns.reply(r), { status: 406, body: { resourceType: "OperationOutcome", issue: ctx.is.contains({ code: "not-supported" }) } });
      },
    },

    // ---------------------------------------------------------------- _format=fhir
    "format-fhir": {
      title: "[fhir-format] _format=fhir returns Parameters with one row per result row, typed values",
      features: ["op:sql-run"], fixtures: ["data"], readOnly: true,
      test: async ctx => {
        const r = await ctx.fns.get("$sql-run", { subjectReference: VD, _format: "fhir" });
        if (r.status === 400) ctx.unsupported("_format=fhir is optional (MAY) and this server rejects it");
        ctx.match({ status: r.status, body: ctx.fns.json(r.text) }, {
          status: 200,
          body: { resourceType: "Parameters", parameter: { $length: 3, $every: { name: "row", part: ctx.is.contains({ name: "birth_date", valueDate: ctx.is.Date }) } } },
        });
      },
    },
    "format-fhir-sqlquery": {
      title: "_format=fhir on a SQLQuery: Parameters served as application/fhir+json, one row per result row, integers typed",
      features: ["op:sql-run"], fixtures: ["data"], readOnly: true,
      test: async ctx => {
        const r = await ctx.fns.post("$sql-run", { resourceType: "Parameters", parameter: [
          { name: "subjectReference", valueReference: { reference: "Library/ftsof-count" } },
          { name: "_format", valueCode: "fhir" },
        ] });
        ctx.fns.skipIfNoFhirFormat(r);
        ctx.match(r, { status: 200, headers: { "content-type": /application\/fhir\+json/ } });
        const body = ctx.fns.object(ctx.fns.json(r.text));
        ctx.match(body, { resourceType: "Parameters", parameter: { $length: 2, $every: { name: "row" } } });
        const byGender = ctx.fns.fhirRows(body).sort((a, b) => JSON.stringify(a.gender).localeCompare(JSON.stringify(b.gender)));
        ctx.match(byGender, [{ gender: { valueString: "female" }, n: ctx.fns.exactNumber(2) }, { gender: { valueString: "male" }, n: ctx.fns.exactNumber(1) }]);
      },
    },
    "format-fhir-retyped-column": {
      title: "_format=fhir types a column by its SQL value: COUNT(*) AS gender is an integer, not the view's code",
      features: ["op:sql-run"], fixtures: ["data"], readOnly: true,
      data: { subjectResource: sqlQuery("SELECT COUNT(*) AS gender FROM pts", [{ resource: "http://fhirtone.dev/sof/ViewDefinition/ftsof-patients", label: "pts" }]) },
      test: async ctx => {
        const r = await ctx.fns.post("$sql-run", { resourceType: "Parameters", parameter: [{ name: "subjectResource", resource: ctx.test.data.subjectResource }, { name: "_format", valueCode: "fhir" }] });
        ctx.fns.skipIfNoFhirFormat(r);
        ctx.expect(r.status, r.text.slice(0, 500)).toBe(200);
        ctx.match(ctx.fns.fhirRows(ctx.fns.json(r.text)), [{ gender: ctx.fns.exactNumber(3) }]);
      },
    },
    "format-fhir-case-text": {
      title: "_format=fhir keeps the text of a CASE expression under a boolean column's name as valueString",
      features: ["op:sql-run"], fixtures: ["data"], readOnly: true,
      data: {
        subjectResource: sqlQuery(
          "SELECT id, CASE WHEN multiple_birth THEN 'yes' ELSE 'no' END AS multiple_birth FROM b WHERE id = 'ftsof-p1'",
          [{ resource: "http://fhirtone.dev/sof/ViewDefinition/ftsof-births", label: "b" }],
        ),
      },
      test: async ctx => {
        const r = await ctx.fns.post("$sql-run", { resourceType: "Parameters", parameter: [{ name: "subjectResource", resource: ctx.test.data.subjectResource }, { name: "_format", valueCode: "fhir" }] });
        ctx.fns.skipIfNoFhirFormat(r);
        ctx.expect(r.status, r.text.slice(0, 500)).toBe(200);
        ctx.match(ctx.fns.fhirRows(ctx.fns.json(r.text)), [{ multiple_birth: { valueString: "no" } }]);
      },
    },
    "format-fhir-binary": {
      title: "_format=fhir encodes a binary column as valueBase64Binary",
      features: ["op:sql-run"], fixtures: ["data"], readOnly: true,
      data: {
        subjectResource: sqlQuery("SELECT id, X'00FF' AS blob FROM pts WHERE id = 'ftsof-p1'", [{ resource: "http://fhirtone.dev/sof/ViewDefinition/ftsof-patients", label: "pts" }]),
      },
      test: async ctx => {
        const r = await ctx.fns.post("$sql-run", { resourceType: "Parameters", parameter: [{ name: "subjectResource", resource: ctx.test.data.subjectResource }, { name: "_format", valueCode: "fhir" }] });
        ctx.fns.skipIfNoFhirFormat(r);
        // the binary literal is SQLite and ANSI syntax; an engine that cannot parse it says so with 422
        if (r.status === 422) ctx.unsupported(`the engine does not accept the binary literal X'00FF': ${r.text.slice(0, 200)}`);
        ctx.expect(r.status, r.text.slice(0, 500)).toBe(200);
        ctx.match(ctx.fns.fhirRows(ctx.fns.json(r.text)), [{ id: { valueString: "ftsof-p1" }, blob: { valueBase64Binary: "AP8=" } }]);
      },
    },
    "format-fhir-null": {
      title: "_format=fhir omits the part of an SQL NULL",
      features: ["op:sql-run"], fixtures: ["data"], readOnly: true,
      test: async ctx => {
        const r = await ctx.fns.post("$sql-run", { resourceType: "Parameters", parameter: [
          { name: "subjectReference", valueReference: { reference: "ViewDefinition/ftsof-births" } },
          { name: "_format", valueCode: "fhir" },
        ] });
        ctx.fns.skipIfNoFhirFormat(r);
        ctx.expect(r.status, r.text.slice(0, 500)).toBe(200);
        const p3 = ctx.fns.fhirRows(ctx.fns.json(r.text)).find(row => row.id?.valueString === "ftsof-p3");
        ctx.expect(p3, "row of ftsof-p3 (no multipleBirth)").toBeDefined();
        ctx.expect(Object.keys(p3!)).toEqual(["id"]);
      },
    },
    "format-fhir-empty": {
      title: "_format=fhir with zero rows is a Parameters with no parameter element",
      features: ["op:sql-run"], fixtures: ["data"], readOnly: true,
      test: async ctx => {
        // Library/ftsof-empty is the SQLView "SELECT id, gender FROM pts WHERE 1 = 0"
        const r = await ctx.fns.post("$sql-run", { resourceType: "Parameters", parameter: [
          { name: "subjectReference", valueReference: { reference: "Library/ftsof-empty" } },
          { name: "_format", valueCode: "fhir" },
        ] });
        ctx.fns.skipIfNoFhirFormat(r);
        ctx.match(ctx.fns.reply(r), { status: 200, body: { resourceType: "Parameters", parameter: ctx.is.Undefined } });
      },
    },

    // ---------------------------------------------------------------- value types in flat formats
    "format-json-binary-base64": {
      title: "[viewdef-7] a binary column is base64 text in json",
      features: ["op:sql-run"], fixtures: ["data"], readOnly: true,
      data: {
        subjectResource: sqlQuery("SELECT id, X'00FF' AS blob FROM pts WHERE id = 'ftsof-p1'", [{ resource: "http://fhirtone.dev/sof/ViewDefinition/ftsof-patients", label: "pts" }]),
      },
      test: async ctx => {
        const r = await ctx.fns.post("$sql-run", { resourceType: "Parameters", parameter: [{ name: "subjectResource", resource: ctx.test.data.subjectResource }, { name: "_format", valueCode: "json" }] });
        if (r.status === 422) ctx.unsupported(`the engine does not accept the binary literal X'00FF': ${r.text.slice(0, 200)}`);
        ctx.match(ctx.fns.reply(r), { status: 200 });
        ctx.expect(ctx.fns.json(r.text)).toEqual([{ id: "ftsof-p1", blob: "AP8=" }]);
      },
    },
    "format-json-case-text": {
      title: "a text CASE expression under a boolean column's name stays text in json",
      features: ["op:sql-run"], fixtures: ["data"], readOnly: true,
      data: {
        subjectResource: sqlQuery(
          "SELECT id, CASE WHEN multiple_birth THEN 'yes' ELSE 'no' END AS multiple_birth FROM b WHERE multiple_birth IS NOT NULL ORDER BY id",
          [{ resource: "http://fhirtone.dev/sof/ViewDefinition/ftsof-births", label: "b" }],
        ),
      },
      test: async ctx => {
        const r = await ctx.fns.post("$sql-run", { resourceType: "Parameters", parameter: [{ name: "subjectResource", resource: ctx.test.data.subjectResource }, { name: "_format", valueCode: "json" }] });
        ctx.match(ctx.fns.reply(r), { status: 200 });
        ctx.expect(ctx.fns.json(r.text)).toEqual([
          { id: "ftsof-p1", multiple_birth: "no" },
          { id: "ftsof-p2", multiple_birth: "yes" },
        ]);
      },
    },
    "format-count-under-boolean-name": {
      title: "a COUNT(*) under a boolean column's name stays a number in json and fhir",
      features: ["op:sql-run"], fixtures: ["data"], readOnly: true,
      data: { subjectResource: sqlQuery("SELECT COUNT(*) AS multiple_birth FROM b", [{ resource: "http://fhirtone.dev/sof/ViewDefinition/ftsof-births", label: "b" }]) },
      test: async ctx => {
        const j = await ctx.fns.post("$sql-run", { resourceType: "Parameters", parameter: [{ name: "subjectResource", resource: ctx.test.data.subjectResource }, { name: "_format", valueCode: "json" }] });
        ctx.match(ctx.fns.reply(j), { status: 200 });
        ctx.expect(ctx.fns.json(j.text)).toEqual([{ multiple_birth: 3 }]);
        const f = await ctx.fns.post("$sql-run", { resourceType: "Parameters", parameter: [{ name: "subjectResource", resource: ctx.test.data.subjectResource }, { name: "_format", valueCode: "fhir" }] });
        ctx.fns.skipIfNoFhirFormat(f);
        ctx.expect(f.status, f.text.slice(0, 500)).toBe(200);
        ctx.match(ctx.fns.fhirRows(ctx.fns.json(f.text)), [{ multiple_birth: ctx.fns.exactNumber(3) }]);
      },
    },

    // ---------------------------------------------------------------- _limit
    "limit": {
      title: "[row-limit] _limit caps the rows returned",
      features: ["op:sql-run"], fixtures: ["data"], readOnly: true,
      test: async ctx => {
        const r = await ctx.fns.get("$sql-run", { subjectReference: VD, _limit: "2", _format: "json" });
        ctx.match({ status: r.status, body: ctx.fns.json(r.text) }, { status: 200, body: { $length: 2 } });
      },
    },
    "limit-sqlquery": {
      title: "_limit applies after a SQLQuery is evaluated: it truncates rows and never changes an aggregate",
      features: ["op:sql-run"], fixtures: ["data"], readOnly: true,
      test: async ctx => {
        const r = await ctx.fns.post("$sql-run", { resourceType: "Parameters", parameter: [
          { name: "subjectReference", valueReference: { reference: "Library/ftsof-count" } },
          { name: "_limit", valueInteger: 1 },
          { name: "_format", valueCode: "json" },
        ] });
        // ftsof-count is ordered by gender: female (2) comes first, and its count is still 2
        ctx.match(ctx.fns.reply(r), { status: 200, body: { $length: 1 } });
        ctx.match(ctx.fns.json(r.text), [{ gender: "female", n: 2 }]);
      },
    },
  },
});
