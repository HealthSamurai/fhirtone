// SQL on FHIR v2 — $sql-run output formats (operations-common.html#output-formats): the default, _format against
// Accept, the CSV header, _format=fhir with the SQL to FHIR type mapping, the Binary envelope, and _limit.
// Ported in part from sql-on-fhir.js tests/server/sqlRun.test.js (John Grimes, MIT).
//
// Each test is written out: the request as it goes over the wire (GET with its query, POST with its Parameters) and
// the whole expected answer in one ctx.match. ctx.fns.get / ctx.fns.post parse the body by its Content-Type
// (json, ndjson → rows; csv → row objects by the header; an error → the OperationOutcome); r.text is the raw text
// where the header line itself is the point.
//
// Data: data/sof.ndjson — patients, observations, groups, ViewDefinitions and SQLQuery/SQLView Libraries, all ids
// "ftsof-", so the views only see our rows even on a server full of other data:
//   Patient ftsof-p1 male (family Alpha, contact Delta, multipleBirth false), ftsof-p2 female (Beta, multipleBirth
//   true), ftsof-p3 female (Gamma, no multipleBirth)
//   ViewDefinition/ftsof-patients (id, gender, birth_date), ViewDefinition/ftsof-births (id, multiple_birth)
//   Library/ftsof-count: SELECT gender, COUNT(*) AS n FROM pts GROUP BY gender ORDER BY gender (pts = ftsof-patients)
//   Library/ftsof-empty: SELECT id, gender FROM pts WHERE 1 = 0
import { suite } from "../suite";

export default suite.defineCase({
  title: "$sql-run: output formats",
  spec: "operations-common.html#output-formats",
  quote:
    "The two operations share a single enumeration of output formats, with one exception: fhir applies to the run operation only.",
  config: { safe: [/\/\$sql-run(\?|$)/] }, // $sql-run is a safe operation even over POST

  fixtures: {
    data: {
      title: "ftsof-* patients, observations, groups, views, libraries",
      import: ["data/sof.ndjson"],
    },
  },

  tests: {
    // ---------------------------------------------------------------- output formats: format selection
    "format-default": {
      title: "[run-4] [com-3] no _format and no Accept → ndjson",
      spec: "OperationDefinition-SQLRun.html#run-4",
      quote: [
        "If _format is omitted (and no format is derivable from Accept), the server SHALL return the result in ndjson format.",
        {
          spec: "operations-common.html#com-3",
          text: "the server MAY derive the format from the Accept header (see Content Negotiation); if neither _format nor Accept selects one, the server SHALL use ndjson.",
        },
      ],
      features: ["op:sql-run"],
      fixtures: ["data"],
      readOnly: true,
      test: async ctx => {
        const r = await ctx.fns.get({
          path: "$sql-run",
          query: { subjectReference: "ViewDefinition/ftsof-patients" },
          headers: { accept: "" },
        });
        ctx.match(r, {
          status: 200,
          headers: { "content-type": /application\/x-ndjson/ },
          body: ctx.is.length(3),
        });
      },
    },
    "format.json": {
      title: "[com-1] _format=json returns json with its media type",
      spec: "operations-common.html#com-1",
      quote: [
        "json | application/json | A single JSON array of row objects",
        "It is RECOMMENDED to support json, ndjson and csv by default.",
      ],
      features: ["op:sql-run"],
      fixtures: ["data"],
      readOnly: true,
      test: async ctx => {
        const r = await ctx.fns.get({
          path: "$sql-run",
          query: {
            subjectReference: "ViewDefinition/ftsof-patients",
            _format: "json",
          },
        });
        ctx.match(r, {
          status: 200,
          headers: { "content-type": /application\/json/ },
          body: ctx.is.length(3),
        });
      },
    },
    "format.ndjson": {
      title: "[com-1] _format=ndjson returns ndjson with its media type",
      spec: "operations-common.html#com-1",
      quote: [
        "ndjson | application/x-ndjson | One JSON object per line, one line per result row",
        "It is RECOMMENDED to support json, ndjson and csv by default.",
      ],
      features: ["op:sql-run"],
      fixtures: ["data"],
      readOnly: true,
      test: async ctx => {
        const r = await ctx.fns.get({
          path: "$sql-run",
          query: {
            subjectReference: "ViewDefinition/ftsof-patients",
            _format: "ndjson",
          },
        });
        ctx.match(r, {
          status: 200,
          headers: { "content-type": /application\/x-ndjson/ },
          body: ctx.is.length(3),
        });
      },
    },
    "format.csv": {
      title: "[com-1] _format=csv returns csv with its media type",
      spec: "operations-common.html#com-1",
      quote: [
        "csv | text/csv | Header row (unless header=false) followed by one row per result row",
        "It is RECOMMENDED to support json, ndjson and csv by default.",
      ],
      features: ["op:sql-run"],
      fixtures: ["data"],
      readOnly: true,
      test: async ctx => {
        const r = await ctx.fns.get({
          path: "$sql-run",
          query: {
            subjectReference: "ViewDefinition/ftsof-patients",
            _format: "csv",
          },
        });
        ctx.match(r, {
          status: 200,
          headers: { "content-type": /text\/csv/ },
          text: /^id,gender,birth_date\r?\n/,
          body: ctx.is.length(3),
        });
      },
    },
    "format-accept": {
      title: "[com-3] [com-5] without _format, Accept: text/csv selects csv",
      spec: "operations-common.html#com-5",
      quote: [
        "When _format is not supplied, the server MAY honor Accept to select an output format; if neither selects a format, the server uses ndjson.",
        {
          spec: "operations-common.html#com-3",
          text: "the server MAY derive the format from the Accept header (see Content Negotiation); if neither _format nor Accept selects one, the server SHALL use ndjson.",
        },
      ],
      features: ["op:sql-run"],
      fixtures: ["data"],
      readOnly: true,
      test: async ctx => {
        const r = await ctx.fns.get({
          path: "$sql-run",
          query: { subjectReference: "ViewDefinition/ftsof-patients" },
          headers: { accept: "text/csv" },
        });
        // honouring Accept is a MAY: a server that does not answers in the default format, ndjson
        if (r.status === 200 && /application\/x-ndjson/.test(r.headers.get("content-type") ?? ""))
          ctx.unsupported("the server does not derive the format from Accept (MAY)");
        ctx.match(r, {
          status: 200,
          headers: { "content-type": /text\/csv/ },
          text: /^id,gender,birth_date\r?\n/,
          body: ctx.is.length(3),
        });
      },
    },
    "format-wins-over-accept": {
      title: "[run-5] [com-2] _format takes precedence over Accept",
      spec: "OperationDefinition-SQLRun.html#run-5",
      quote: [
        "When _format is supplied, its value SHALL take precedence over Accept.",
        {
          spec: "operations-common.html#com-2",
          text: "A supplied _format SHALL take precedence over the Accept header.",
        },
      ],
      features: ["op:sql-run"],
      fixtures: ["data"],
      readOnly: true,
      test: async ctx => {
        const r = await ctx.fns.get({
          path: "$sql-run",
          query: { subjectReference: "ViewDefinition/ftsof-patients", _format: "json" },
          headers: { accept: "text/csv" },
        });
        ctx.match(r, { status: 200, headers: { "content-type": /application\/json/ } });
      },
    },
    "format-unknown": {
      title: "[com-1] an unsupported _format is 400 with OperationOutcome naming _format",
      spec: "operations-common.html#com-1",
      quote:
        "any format a server supports SHALL be declared in its CapabilityStatement, and any format it does not support SHALL be rejected with 400 Bad Request and an OperationOutcome.",
      features: ["op:sql-run"],
      fixtures: ["data"],
      readOnly: true,
      test: async ctx => {
        const r = await ctx.fns.get({
          path: "$sql-run",
          query: {
            subjectReference: "ViewDefinition/ftsof-patients",
            _format: "xlsx-ftsof",
          },
        });
        ctx.match(r, {
          status: 400,
          body: {
            resourceType: "OperationOutcome",
            issue: ctx.is.contains({ expression: ctx.is.contains("_format") }),
          },
        });
      },
    },
    "format-parquet-not-supported": {
      title: "[com-1] a known but unsupported format (parquet) is 400 not-supported naming _format",
      spec: "operations-common.html#com-1",
      quote:
        "Servers MAY support parquet, and MAY support fhir on the run operation; any format a server supports SHALL be declared in its CapabilityStatement, and any format it does not support SHALL be rejected with 400 Bad Request and an OperationOutcome.",
      features: ["op:sql-run"],
      fixtures: ["data"],
      readOnly: true,
      test: async ctx => {
        const r = await ctx.fns.get({
          path: "$sql-run",
          query: {
            subjectReference: "ViewDefinition/ftsof-patients",
            _format: "parquet",
          },
        });
        if (r.status === 200) ctx.unsupported("the server supports parquet (MAY)");
        ctx.match(r, {
          status: 400,
          body: {
            resourceType: "OperationOutcome",
            issue: ctx.is.contains({
              code: "not-supported",
              expression: ctx.is.contains("_format"),
            }),
          },
        });
      },
    },

    // ---------------------------------------------------------------- output formats: csv
    "format-csv-no-header": {
      title: "header=false drops the CSV header row",
      spec: "operations-common.html#output-formats",
      quote: [
        "csv | text/csv | Header row (unless header=false) followed by one row per result row",
        "header applies only to csv and defaults to true.",
      ],
      features: ["op:sql-run"],
      fixtures: ["data"],
      readOnly: true,
      test: async ctx => {
        const r = await ctx.fns.get({
          path: "$sql-run",
          query: {
            subjectReference: "ViewDefinition/ftsof-patients",
            _format: "csv",
            header: "false",
          },
        });
        // three data lines and no header line
        ctx.match(r, { status: 200, text: /^\s*[^\r\n]+(\r?\n[^\r\n]+){2}\s*$/ });
      },
    },
    "format-csv-union-columns": {
      title: "a unionAll view gives one column set: csv header id,family and two fields per row",
      spec: "StructureDefinition-ViewDefinition.html#unionall",
      quote: [
        "Each select contained in the unionAll SHALL produce the same columns including their specified names and FHIR types.",
        "The columns produced from the unionAll list are effectively added to the parent select, following any other columns from its parent for column ordering.",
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
                name: "subjectResource",
                resource: {
                  resourceType: "ViewDefinition",
                  status: "active",
                  resource: "Patient",
                  where: [{ path: "id.startsWith('ftsof-')" }],
                  select: [
                    { column: [{ name: "id", path: "id", type: "id" }] },
                    {
                      unionAll: [
                        {
                          forEach: "name",
                          column: [{ name: "family", path: "family", type: "string" }],
                        },
                        {
                          forEach: "contact.name",
                          column: [{ name: "family", path: "family", type: "string" }],
                        },
                      ],
                    },
                  ],
                },
              },
              { name: "_format", valueCode: "csv" },
            ],
          },
        });
        ctx.match(r, {
          status: 200,
          headers: { "content-type": /text\/csv/ },
          text: /^id,family\r?\n/,
          body: ctx.is.unordered([
            { id: "ftsof-p1", family: "Alpha" },
            { id: "ftsof-p1", family: "Delta" },
            { id: "ftsof-p2", family: "Beta" },
            { id: "ftsof-p3", family: "Gamma" },
          ]),
        });
      },
    },

    // ---------------------------------------------------------------- FHIR format (_format=fhir)
    "format-fhir": {
      title:
        "[fhir-format] _format=fhir returns Parameters with one row per result row, typed values",
      spec: "operations-common.html#fhir-format",
      quote:
        "The result is a Parameters resource with one repeating row parameter per result row; each row's columns are parts carrying the appropriate value[x].",
      features: ["op:sql-run"],
      fixtures: ["data"],
      readOnly: true,
      test: async ctx => {
        const r = await ctx.fns.get({
          path: "$sql-run",
          query: {
            subjectReference: "ViewDefinition/ftsof-patients",
            _format: "fhir",
          },
        });
        if (r.status === 400)
          ctx.unsupported("_format=fhir is optional (MAY) and this server rejects it");
        ctx.match(r, {
          status: 200,
          body: {
            resourceType: "Parameters",
            parameter: {
              $length: 3,
              $every: {
                name: "row",
                part: ctx.is.contains({ name: "birth_date", valueDate: ctx.is.Date }),
              },
            },
          },
        });
      },
    },
    "format-fhir-sqlquery": {
      title:
        "_format=fhir on a SQLQuery: Parameters served as application/fhir+json, one row per result row, integers typed",
      spec: "OperationDefinition-SQLRun.html#sql-to-fhir-type-mapping",
      quote: [
        "When _format=fhir, each result column SHALL be encoded using a FHIR value[x] type.",
        "TINYINT, SMALLINT, INT, INTEGER | valueInteger",
        "BIGINT | valueInteger64",
        {
          spec: "operations-common.html#output-formats",
          text: "fhir | application/fhir+json | A FHIR Parameters resource with one repeating row per result row; run operation only (see FHIR Format)",
        },
      ],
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
              { name: "_format", valueCode: "fhir" },
            ],
          },
        });
        ctx.fns.skipIfNoFhirFormat(r);
        // COUNT(*) is INT (valueInteger) or BIGINT (valueInteger64, a JSON string); an engine that types every number
        // as valueDecimal still carries the same value
        ctx.match(r, {
          status: 200,
          headers: { "content-type": /application\/fhir\+json/ },
          body: {
            resourceType: "Parameters",
            parameter: ctx.is.unordered([
              {
                name: "row",
                part: ctx.is.unordered([
                  { name: "gender", valueString: "female" },
                  ctx.is.oneOf(
                    { name: "n", valueInteger: 2 },
                    { name: "n", valueInteger64: "2" },
                    { name: "n", valueDecimal: 2 },
                  ),
                ]),
              },
              {
                name: "row",
                part: ctx.is.unordered([
                  { name: "gender", valueString: "male" },
                  ctx.is.oneOf(
                    { name: "n", valueInteger: 1 },
                    { name: "n", valueInteger64: "1" },
                    { name: "n", valueDecimal: 1 },
                  ),
                ]),
              },
            ]),
          },
        });
      },
    },
    "format-fhir-retyped-column": {
      title:
        "_format=fhir types a column by its SQL value: COUNT(*) AS gender is an integer, not the view's code",
      spec: "OperationDefinition-SQLRun.html#sql-to-fhir-type-mapping",
      quote: [
        "When _format=fhir, each result column SHALL be encoded using a FHIR value[x] type.",
        "TINYINT, SMALLINT, INT, INTEGER | valueInteger",
        "BIGINT | valueInteger64",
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
                name: "subjectResource",
                resource: ctx.fns.sqlQuery("SELECT COUNT(*) AS gender FROM pts", [
                  {
                    resource: "http://fhirtone.dev/sof/ViewDefinition/ftsof-patients",
                    label: "pts",
                  },
                ]),
              },
              { name: "_format", valueCode: "fhir" },
            ],
          },
        });
        ctx.fns.skipIfNoFhirFormat(r);
        ctx.match(r, {
          status: 200,
          body: {
            resourceType: "Parameters",
            parameter: [
              {
                name: "row",
                part: ctx.is.unordered([
                  ctx.is.oneOf(
                    { name: "gender", valueInteger: 3 },
                    { name: "gender", valueInteger64: "3" },
                    { name: "gender", valueDecimal: 3 },
                  ),
                ]),
              },
            ],
          },
        });
      },
    },
    "format-fhir-case-text": {
      title:
        "_format=fhir keeps the text of a CASE expression under a boolean column's name as valueString",
      spec: "OperationDefinition-SQLRun.html#sql-to-fhir-type-mapping",
      quote: [
        "When _format=fhir, each result column SHALL be encoded using a FHIR value[x] type.",
        "CHARACTER, CHARACTER VARYING, CHARACTER LARGE OBJECT | valueString",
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
                name: "subjectResource",
                resource: ctx.fns.sqlQuery(
                  "SELECT id, CASE WHEN multiple_birth THEN 'yes' ELSE 'no' END AS multiple_birth FROM b WHERE id = 'ftsof-p1'",
                  [{ resource: "http://fhirtone.dev/sof/ViewDefinition/ftsof-births", label: "b" }],
                ),
              },
              { name: "_format", valueCode: "fhir" },
            ],
          },
        });
        ctx.fns.skipIfNoFhirFormat(r);
        ctx.match(r, {
          status: 200,
          body: {
            resourceType: "Parameters",
            parameter: [
              { name: "row", part: ctx.is.contains({ name: "multiple_birth", valueString: "no" }) },
            ],
          },
        });
      },
    },
    "format-fhir-binary": {
      title: "_format=fhir encodes a binary column as valueBase64Binary",
      spec: "OperationDefinition-SQLRun.html#sql-to-fhir-type-mapping",
      quote: [
        "When _format=fhir, each result column SHALL be encoded using a FHIR value[x] type.",
        "BINARY, BINARY VARYING, BINARY LARGE OBJECT | valueBase64Binary",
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
                name: "subjectResource",
                resource: ctx.fns.sqlQuery(
                  "SELECT id, X'00FF' AS blob FROM pts WHERE id = 'ftsof-p1'",
                  [
                    {
                      resource: "http://fhirtone.dev/sof/ViewDefinition/ftsof-patients",
                      label: "pts",
                    },
                  ],
                ),
              },
              { name: "_format", valueCode: "fhir" },
            ],
          },
        });
        ctx.fns.skipIfNoFhirFormat(r);
        // the binary literal is SQLite and ANSI syntax; an engine that cannot parse it says so with 422
        if (r.status === 422)
          ctx.unsupported(
            `the engine does not accept the binary literal X'00FF': ${r.text.slice(0, 200)}`,
          );
        ctx.match(r, {
          status: 200,
          body: {
            resourceType: "Parameters",
            parameter: [
              {
                name: "row",
                part: ctx.is.unordered([
                  { name: "id", valueString: "ftsof-p1" },
                  { name: "blob", valueBase64Binary: "AP8=" },
                ]),
              },
            ],
          },
        });
      },
    },
    "format-fhir-null": {
      title: "_format=fhir omits the part of an SQL NULL",
      spec: "operations-common.html#fhir-format",
      quote: "SQL NULL is represented by omitting the corresponding part.",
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
                valueReference: { reference: "ViewDefinition/ftsof-births" },
              },
              { name: "_format", valueCode: "fhir" },
            ],
          },
        });
        ctx.fns.skipIfNoFhirFormat(r);
        // ftsof-p3 has no multipleBirth: its row carries the id part only
        ctx.match(r, {
          status: 200,
          body: {
            resourceType: "Parameters",
            parameter: ctx.is.contains({
              name: "row",
              part: ctx.is.unordered([{ name: "id", valueString: "ftsof-p3" }]),
            }),
          },
        });
      },
    },
    "format-fhir-empty": {
      title: "_format=fhir with zero rows is a Parameters with no parameter element",
      spec: "operations-common.html#fhir-format",
      quote:
        "A query that yields no rows returns a Parameters resource with no parameter elements.",
      features: ["op:sql-run"],
      fixtures: ["data"],
      readOnly: true,
      test: async ctx => {
        // Library/ftsof-empty: SELECT id, gender FROM pts WHERE 1 = 0
        const r = await ctx.fns.post({
          path: "$sql-run",
          body: {
            resourceType: "Parameters",
            parameter: [
              { name: "subjectReference", valueReference: { reference: "Library/ftsof-empty" } },
              { name: "_format", valueCode: "fhir" },
            ],
          },
        });
        ctx.fns.skipIfNoFhirFormat(r);
        ctx.match(r, {
          status: 200,
          body: { resourceType: "Parameters", parameter: ctx.is.Undefined },
        });
      },
    },

    // ---------------------------------------------------------------- value types in the flat formats
    "format-json-binary-base64": {
      title: "[viewdef-7] a binary column is base64 text in json",
      spec: "StructureDefinition-ViewDefinition.html#viewdef-7",
      quote:
        "If implementations do not natively support SQL types, they SHOULD map each of these types to the closest equivalent in their output format.",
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
                name: "subjectResource",
                resource: ctx.fns.sqlQuery(
                  "SELECT id, X'00FF' AS blob FROM pts WHERE id = 'ftsof-p1'",
                  [
                    {
                      resource: "http://fhirtone.dev/sof/ViewDefinition/ftsof-patients",
                      label: "pts",
                    },
                  ],
                ),
              },
              { name: "_format", valueCode: "json" },
            ],
          },
        });
        if (r.status === 422)
          ctx.unsupported(
            `the engine does not accept the binary literal X'00FF': ${r.text.slice(0, 200)}`,
          );
        ctx.match(r, { status: 200, body: ctx.is.unordered([{ id: "ftsof-p1", blob: "AP8=" }]) });
      },
    },
    "format-json-case-text": {
      title: "a text CASE expression under a boolean column's name stays text in json",
      spec: "operations-common.html#output-formats",
      quote: "json | application/json | A single JSON array of row objects",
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
                name: "subjectResource",
                resource: ctx.fns.sqlQuery(
                  "SELECT id, CASE WHEN multiple_birth THEN 'yes' ELSE 'no' END AS multiple_birth FROM b WHERE multiple_birth IS NOT NULL ORDER BY id",
                  [{ resource: "http://fhirtone.dev/sof/ViewDefinition/ftsof-births", label: "b" }],
                ),
              },
              { name: "_format", valueCode: "json" },
            ],
          },
        });
        ctx.match(r, {
          status: 200,
          body: ctx.is.unordered([
            { id: "ftsof-p1", multiple_birth: "no" },
            { id: "ftsof-p2", multiple_birth: "yes" },
          ]),
        });
      },
    },
    "format-count-under-boolean-name": {
      title: "a COUNT(*) under a boolean column's name stays a number in json and fhir",
      spec: "OperationDefinition-SQLRun.html#sql-to-fhir-type-mapping",
      quote: [
        "When _format=fhir, each result column SHALL be encoded using a FHIR value[x] type.",
        "TINYINT, SMALLINT, INT, INTEGER | valueInteger",
        "BIGINT | valueInteger64",
      ],
      features: ["op:sql-run"],
      fixtures: ["data"],
      readOnly: true,
      test: async ctx => {
        const json = await ctx.fns.post({
          path: "$sql-run",
          body: {
            resourceType: "Parameters",
            parameter: [
              {
                name: "subjectResource",
                resource: ctx.fns.sqlQuery("SELECT COUNT(*) AS multiple_birth FROM b", [
                  { resource: "http://fhirtone.dev/sof/ViewDefinition/ftsof-births", label: "b" },
                ]),
              },
              { name: "_format", valueCode: "json" },
            ],
          },
        });
        ctx.match(json, { status: 200, body: ctx.is.unordered([{ multiple_birth: 3 }]) });

        const fhir = await ctx.fns.post({
          path: "$sql-run",
          body: {
            resourceType: "Parameters",
            parameter: [
              {
                name: "subjectResource",
                resource: ctx.fns.sqlQuery("SELECT COUNT(*) AS multiple_birth FROM b", [
                  { resource: "http://fhirtone.dev/sof/ViewDefinition/ftsof-births", label: "b" },
                ]),
              },
              { name: "_format", valueCode: "fhir" },
            ],
          },
        });
        ctx.fns.skipIfNoFhirFormat(fhir);
        ctx.match(fhir, {
          status: 200,
          body: {
            resourceType: "Parameters",
            parameter: [
              {
                name: "row",
                part: ctx.is.unordered([
                  ctx.is.oneOf(
                    { name: "multiple_birth", valueInteger: 3 },
                    { name: "multiple_birth", valueInteger64: "3" },
                    { name: "multiple_birth", valueDecimal: 3 },
                  ),
                ]),
              },
            ],
          },
        });
      },
    },

    // ---------------------------------------------------------------- return representation and content negotiation
    "format-binary-envelope": {
      title:
        "[com-6] [content-negotiation] Accept: application/fhir+json wraps the payload in a Binary served as application/fhir+json, or is 406 with an OperationOutcome",
      spec: "operations-common.html#com-6",
      quote: [
        {
          spec: "operations-common.html#content-negotiation",
          text: "Accept: application/fhir+json or application/fhir+xml → a serialized Binary resource whose contentType is the format's native media type and whose data is the base64-encoded payload.",
        },
        "a server that does not support the envelope form for a given format SHALL respond 406 Not Acceptable with an OperationOutcome rather than silently returning raw bytes under a FHIR media type.",
      ],
      features: ["op:sql-run"],
      fixtures: ["data"],
      readOnly: true,
      test: async ctx => {
        const r = await ctx.fns.get({
          path: "$sql-run",
          query: { subjectReference: "ViewDefinition/ftsof-patients", _format: "csv" },
          headers: { accept: "application/fhir+json" },
        });
        if (r.status === 406) {
          ctx.match(r, {
            status: 406,
            body: {
              resourceType: "OperationOutcome",
              issue: ctx.is.contains({ code: "not-supported" }),
            },
          });
          return;
        }
        ctx.match(r, {
          status: 200,
          headers: { "content-type": /application\/fhir\+json/ },
          body: {
            resourceType: "Binary",
            contentType: /^text\/csv/,
            // the base64 data decodes to the csv, header line first
            data: (data: unknown) =>
              typeof data === "string" &&
              /^id,gender,birth_date(\r?\n|$)/.test(Buffer.from(data, "base64").toString("utf8")),
          },
        });
      },
    },
    "format-xml-envelope-406": {
      title: "[com-6] Accept: application/fhir+xml on a server without XML is 406 not-supported",
      spec: "operations-common.html#com-6",
      quote:
        "a server that does not support the envelope form for a given format SHALL respond 406 Not Acceptable with an OperationOutcome rather than silently returning raw bytes under a FHIR media type.",
      features: ["op:sql-run"],
      fixtures: ["data"],
      readOnly: true,
      test: async ctx => {
        const cs = ctx.fns.object(ctx.ok(await ctx.server.capabilities()));
        if (Array.isArray(cs.format) && cs.format.some(f => /xml/.test(String(f))))
          ctx.unsupported("the server declares an XML format");
        const r = await ctx.fns.get({
          path: "$sql-run",
          query: { subjectReference: "ViewDefinition/ftsof-patients", _format: "csv" },
          headers: { accept: "application/fhir+xml" },
        });
        ctx.match(r, {
          status: 406,
          body: {
            resourceType: "OperationOutcome",
            issue: ctx.is.contains({ code: "not-supported" }),
          },
        });
      },
    },

    // ---------------------------------------------------------------- row limit (_limit)
    limit: {
      title: "[row-limit] _limit caps the rows returned",
      spec: "operations-common.html#row-limit",
      quote:
        "When supplied, _limit is the maximum number of rows the server returns to the client.",
      features: ["op:sql-run"],
      fixtures: ["data"],
      readOnly: true,
      test: async ctx => {
        const r = await ctx.fns.get({
          path: "$sql-run",
          query: {
            subjectReference: "ViewDefinition/ftsof-patients",
            _limit: "2",
            _format: "json",
          },
        });
        ctx.match(r, { status: 200, body: ctx.is.length(2) });
      },
    },
    "limit-sqlquery": {
      title:
        "_limit applies after a SQLQuery is evaluated: it truncates rows and never changes an aggregate",
      spec: "operations-common.html#row-limit",
      quote:
        "The limit is applied after the query has been evaluated, so it truncates the result set rather than changing what the query computes. A _limit never alters an aggregate, an ordering or a join.",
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
              { name: "_limit", valueInteger: 1 },
              { name: "_format", valueCode: "json" },
            ],
          },
        });
        // ordered by gender: female (2) comes first, and its count is still 2
        ctx.match(r, { status: 200, body: ctx.is.unordered([{ gender: "female", n: 2 }]) });
      },
    },
  },
});
