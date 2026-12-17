// SQL on FHIR v2 — $sql-export rejected requests (OperationDefinition-SQLExport.html#rejected-requests): every
// invalid request is rejected synchronously at kick-off with a 4xx and an OperationOutcome whose issue code and
// expression the table gives; rejection is never deferred to the status URL. Ported in part from sql-on-fhir.js
// sof-js/tests/server/sqlExport.test.js (John Grimes, MIT).
//
// Each test is written out: the kick-off as it goes over the wire and the whole expected answer in one ctx.match.
// ctx.fns.kickOff(parameter, headers?) is POST [base]/$sql-export with Prefer: respond-async and the body
// { resourceType: "Parameters", parameter }; the answer's body is parsed (an error → the OperationOutcome).
// ctx.fns.sqlQuery builds an inline SQLQuery Library from its SQL and its depends-on entries (canonical url → label).
//
// Data: data/sof.ndjson — patients, observations, groups, ViewDefinitions and SQLQuery Libraries, all ids "ftsof-":
//   ViewDefinition/ftsof-patients (url http://fhirtone.dev/sof/ViewDefinition/ftsof-patients): id, gender, birth_date
//   ViewDefinition/ftsof-obs: id, patient, value
//   Library/ftsof-count: SELECT gender, COUNT(*) AS n FROM pts GROUP BY gender ORDER BY gender (pts = ftsof-patients)
import { suite } from "../suite";

export default suite.defineCase({
  title: "$sql-export: rejected requests",
  spec: "OperationDefinition-SQLExport.html#rejected-requests",
  quote: [
    {
      spec: "OperationDefinition-SQLExport.html#timing-of-rejection",
      text: "Invalid requests are rejected synchronously at kick-off - bad or unsupported parameters, authorisation failures, unresolvable subjects, unresolvable dependencies and unmatched context entries alike. Rejection is never deferred to the status URL.",
    },
    "All error responses (4xx and 5xx) SHOULD include an OperationOutcome resource providing details about the error.",
  ],

  fixtures: {
    data: {
      title: "ftsof-* patients, observations, groups, views, libraries",
      import: ["data/sof.ndjson"],
    },
  },

  tests: {
    // ---------------------------------------------------------------- HTTP methods and the asynchronous pattern
    "export-get": {
      title: "GET on $sql-export is 400 required (it creates a job)",
      spec: "OperationDefinition-SQLExport.html#http-methods",
      quote: [
        "POST: required. The operation creates a job, so it cannot be expressed as a safe GET; a GET on the operation endpoint is rejected with 400 Bad Request.",
        {
          spec: "OperationDefinition-SQLExport.html#rejected-requests",
          text: "400 Bad Request | required | - | Prefer: respond-async absent, or the operation invoked with GET",
        },
      ],
      features: ["op:sql-export"],
      readOnly: true,
      test: async ctx => {
        const r = await ctx.fns.get({
          path: "$sql-export",
          query: { subjectReference: "ViewDefinition/ftsof-patients" },
          headers: { prefer: "respond-async" },
        });
        ctx.match(r, {
          status: 400,
          body: { resourceType: "OperationOutcome", issue: ctx.is.contains({ code: "required" }) },
        });
      },
    },
    "export-no-prefer": {
      title: "missing Prefer: respond-async is 400 required",
      spec: "OperationDefinition-SQLExport.html#rejected-requests",
      quote:
        "400 Bad Request | required | - | Prefer: respond-async absent, or the operation invoked with GET",
      features: ["op:sql-export"],
      fixtures: ["data"],
      test: async ctx => {
        // prefer: "" sends no Prefer header at all
        const r = await ctx.fns.kickOff(
          [
            {
              name: "subject",
              part: [
                { name: "name", valueString: "x" },
                {
                  name: "subjectReference",
                  valueReference: { reference: "ViewDefinition/ftsof-patients" },
                },
              ],
            },
          ],
          { prefer: "" },
        );
        ctx.match(r, {
          status: 400,
          body: { resourceType: "OperationOutcome", issue: ctx.is.contains({ code: "required" }) },
        });
      },
    },

    // ---------------------------------------------------------------- subjects
    "export-no-subject": {
      title: "no subject is 400 required naming subject",
      spec: "OperationDefinition-SQLExport.html#rejected-requests",
      quote: [
        {
          spec: "OperationDefinition-SQLExport.html#input-parameters",
          text: "At least one subject is required; a request supplying none is rejected with 400 Bad Request.",
        },
        "400 Bad Request | required | subject | No subject supplied",
      ],
      features: ["op:sql-export"],
      test: async ctx => {
        const r = await ctx.fns.kickOff([{ name: "_format", valueCode: "csv" }]);
        ctx.match(r, {
          status: 400,
          body: {
            resourceType: "OperationOutcome",
            issue: ctx.is.contains({ code: "required", expression: ctx.is.contains(/^subject\b/) }),
          },
        });
      },
    },
    "export-subject-two-forms": {
      title: "[exp-4] a subject repetition with two naming forms is 400 invalid naming subject",
      spec: "OperationDefinition-SQLExport.html#subject-clarification",
      quote: [
        "Each subject repetition SHALL supply exactly one of the three.",
        {
          spec: "OperationDefinition-SQLExport.html#rejected-requests",
          text: "400 Bad Request | invalid | subject | A repetition supplying none of the three naming forms, or more than one",
        },
      ],
      features: ["op:sql-export"],
      fixtures: ["data"],
      test: async ctx => {
        const r = await ctx.fns.kickOff([
          {
            name: "subject",
            part: [
              {
                name: "subjectCanonical",
                valueCanonical: "http://fhirtone.dev/sof/ViewDefinition/ftsof-patients",
              },
              {
                name: "subjectReference",
                valueReference: { reference: "ViewDefinition/ftsof-obs" },
              },
            ],
          },
        ]);
        ctx.match(r, {
          status: 400,
          body: {
            resourceType: "OperationOutcome",
            issue: ctx.is.contains({ code: "invalid", expression: ctx.is.contains(/^subject\b/) }),
          },
        });
      },
    },
    "export-subject-no-form": {
      title:
        "[exp-4] a subject repetition with a name but no naming form is 400 invalid naming subject",
      spec: "OperationDefinition-SQLExport.html#subject-clarification",
      quote: [
        "Each subject repetition SHALL supply exactly one of the three.",
        {
          spec: "OperationDefinition-SQLExport.html#rejected-requests",
          text: "400 Bad Request | invalid | subject | A repetition supplying none of the three naming forms, or more than one",
        },
      ],
      features: ["op:sql-export"],
      test: async ctx => {
        const r = await ctx.fns.kickOff([
          { name: "subject", part: [{ name: "name", valueString: "only-a-name" }] },
        ]);
        ctx.match(r, {
          status: 400,
          body: {
            resourceType: "OperationOutcome",
            issue: ctx.is.contains({ code: "invalid", expression: ctx.is.contains(/^subject\b/) }),
          },
        });
      },
    },
    "export-parameters-on-view": {
      title: "parameters on a ViewDefinition subject is 400 invalid naming parameters",
      spec: "OperationDefinition-SQLExport.html#parameter-passing",
      quote: [
        {
          spec: "OperationDefinition-SQLExport.html#input-parameters",
          text: "Supplying it where the subject is a ViewDefinition is rejected with 400 Bad Request, because a ViewDefinition declares no parameters.",
        },
        {
          spec: "OperationDefinition-SQLExport.html#rejected-requests",
          text: "400 Bad Request | invalid | parameters | Supplied where that repetition's subject is a ViewDefinition",
        },
      ],
      features: ["op:sql-export"],
      fixtures: ["data"],
      test: async ctx => {
        const r = await ctx.fns.kickOff([
          {
            name: "subject",
            part: [
              {
                name: "subjectCanonical",
                valueCanonical: "http://fhirtone.dev/sof/ViewDefinition/ftsof-patients",
              },
              {
                name: "parameters",
                resource: {
                  resourceType: "Parameters",
                  parameter: [{ name: "x", valueString: "y" }],
                },
              },
            ],
          },
        ]);
        ctx.match(r, {
          status: 400,
          body: {
            resourceType: "OperationOutcome",
            issue: ctx.is.contains({ code: "invalid", expression: ctx.is.contains(/parameters/) }),
          },
        });
      },
    },

    // ---------------------------------------------------------------- export control: _format
    "export-parquet": {
      title: "[com-1] [exp-5] _format=parquet on a server without parquet is 400 not-supported",
      spec: "OperationDefinition-SQLExport.html#format-parameter-clarification",
      quote: [
        "It is RECOMMENDED to support json, ndjson and csv by default; servers MAY support parquet, and SHALL document supported formats in the CapabilityStatement.",
        {
          spec: "operations-common.html#output-formats",
          text: "It is RECOMMENDED to support json, ndjson and csv by default. Servers MAY support parquet, and MAY support fhir on the run operation; any format a server supports SHALL be declared in its CapabilityStatement, and any format it does not support SHALL be rejected with 400 Bad Request and an OperationOutcome.",
        },
      ],
      features: ["op:sql-export"],
      fixtures: ["data"],
      test: async ctx => {
        const cs = await ctx.fns.get({
          path: "metadata",
          headers: { accept: "application/fhir+json" },
        });
        ctx.match(cs, { status: 200 });
        const formats = ctx.fns.object(cs.body).format;
        if (Array.isArray(formats) && formats.some(f => /parquet/i.test(String(f))))
          ctx.unsupported("the server declares parquet (MAY)");
        const r = await ctx.fns.kickOff([
          {
            name: "subject",
            part: [
              { name: "name", valueString: "x" },
              {
                name: "subjectReference",
                valueReference: { reference: "ViewDefinition/ftsof-patients" },
              },
            ],
          },
          { name: "_format", valueCode: "parquet" },
        ]);
        if (r.status === 202) ctx.unsupported("the server accepts parquet (MAY)");
        ctx.match(r, {
          status: 400,
          body: {
            resourceType: "OperationOutcome",
            issue: ctx.is.contains({ code: "not-supported" }),
          },
        });
      },
    },
    "export-fhir-format": {
      title: "[com-16] _format=fhir on $sql-export is 400 invalid naming _format",
      spec: "OperationDefinition-SQLExport.html#format-parameter-clarification",
      quote: [
        "The fhir format is available on the run operation only, because an export produces flat files; requesting it here is rejected with 400 Bad Request.",
        {
          spec: "OperationDefinition-SQLExport.html#rejected-requests",
          text: "400 Bad Request | invalid | _format | fhir requested, which this operation does not offer",
        },
      ],
      features: ["op:sql-export"],
      fixtures: ["data"],
      test: async ctx => {
        const r = await ctx.fns.kickOff([
          {
            name: "subject",
            part: [
              { name: "name", valueString: "x" },
              {
                name: "subjectReference",
                valueReference: { reference: "ViewDefinition/ftsof-patients" },
              },
            ],
          },
          { name: "_format", valueCode: "fhir" },
        ]);
        ctx.match(r, {
          status: 400,
          body: {
            resourceType: "OperationOutcome",
            issue: ctx.is.contains({ code: "invalid", expression: ctx.is.contains("_format") }),
          },
        });
      },
    },

    // ---------------------------------------------------------------- parameters this operation does not offer
    "export-limit": {
      title: "[com-16] _limit on $sql-export is 400 invalid naming _limit",
      spec: "operations-common.html#parameter-asymmetries",
      quote: [
        {
          spec: "operations-common.html#row-limit",
          text: "The export operation does not offer _limit, and supplying it there is rejected with 400 Bad Request; see Parameters that do not apply to every operation.",
        },
        {
          spec: "OperationDefinition-SQLExport.html#rejected-requests",
          text: "400 Bad Request | invalid | _limit | Supplied, which this operation does not offer",
        },
      ],
      features: ["op:sql-export"],
      fixtures: ["data"],
      test: async ctx => {
        const r = await ctx.fns.kickOff([
          {
            name: "subject",
            part: [
              { name: "name", valueString: "x" },
              {
                name: "subjectReference",
                valueReference: { reference: "ViewDefinition/ftsof-patients" },
              },
            ],
          },
          { name: "_limit", valueInteger: 1 },
        ]);
        ctx.match(r, {
          status: 400,
          body: {
            resourceType: "OperationOutcome",
            issue: ctx.is.contains({ code: "invalid", expression: ctx.is.contains("_limit") }),
          },
        });
      },
    },
    "export-source-not-supported": {
      title:
        "[cap-5] a parameter the server does not support (source) is 400 not-supported naming it",
      spec: "operations-capability.html#partial-operation-support",
      quote: [
        "A server supporting only a subset SHALL publish its own OperationDefinition whose base is the canonical URL of the one this guide publishes, declaring only the parameters it supports, and SHALL point CapabilityStatement.rest.operation.definition at its own definition rather than at this guide's.",
        {
          spec: "OperationDefinition-SQLExport.html#rejected-requests",
          text: "400 Bad Request | not-supported | the parameter | A parameter the server does not support (see Declaring partial operation support)",
        },
      ],
      features: ["op:sql-export"],
      fixtures: ["data"],
      test: async ctx => {
        // a server citing the guide's definition claims source (cap-4); one that does not support it leaves it out of
        // its own definition (cap-5) and rejects a request carrying it
        const def = await ctx.fns.operationDefinition("sql-export");
        if (def === "guide")
          return ctx.unsupported(
            "the server cites the guide's $sql-export definition, so it claims to support source",
          );
        if (def === null)
          return ctx.unsupported(
            "the server's own $sql-export OperationDefinition cannot be read to see which parameters it supports",
          );
        if (ctx.fns.list(def.parameter ?? []).some(p => ctx.fns.object(p).name === "source"))
          ctx.unsupported("the server declares source in its own $sql-export definition");
        const r = await ctx.fns.kickOff([
          {
            name: "subject",
            part: [
              { name: "name", valueString: "x" },
              {
                name: "subjectReference",
                valueReference: { reference: "ViewDefinition/ftsof-patients" },
              },
            ],
          },
          { name: "source", valueString: "s3://ftsof-bucket" },
        ]);
        ctx.match(r, {
          status: 400,
          body: {
            resourceType: "OperationOutcome",
            issue: ctx.is.contains({
              code: "not-supported",
              expression: ctx.is.contains("source"),
            }),
          },
        });
      },
    },

    // ---------------------------------------------------------------- unresolvable values
    "export-unknown-subject": {
      title:
        "unresolvable subject is rejected at kick-off: 404 not-found naming subject, never later",
      spec: "OperationDefinition-SQLExport.html#timing-of-rejection",
      quote: [
        "Invalid requests are rejected synchronously at kick-off - bad or unsupported parameters, authorisation failures, unresolvable subjects, unresolvable dependencies and unmatched context entries alike. Rejection is never deferred to the status URL.",
        {
          spec: "OperationDefinition-SQLExport.html#rejected-requests",
          text: "404 Not Found | not-found | subject | An unresolvable subjectCanonical or subjectReference",
        },
      ],
      features: ["op:sql-export"],
      test: async ctx => {
        const r = await ctx.fns.kickOff([
          {
            name: "subject",
            part: [
              { name: "name", valueString: "x" },
              {
                name: "subjectReference",
                valueReference: { reference: "ViewDefinition/ftsof-nope" },
              },
            ],
          },
        ]);
        ctx.match(r, {
          status: 404,
          body: {
            resourceType: "OperationOutcome",
            issue: ctx.is.contains({
              code: "not-found",
              expression: ctx.is.contains(/^subject\b/),
            }),
          },
        });
      },
    },
    "export-patient-unknown": {
      title: "[com-10] [com-16] a patient the server cannot find is 400 not-found naming patient",
      spec: "operations-common.html#filter-resolution-errors",
      quote: [
        "A filter value that names a resource the server cannot find is rejected with 400 Bad Request, not 404 Not Found.",
        "The response SHALL carry an OperationOutcome whose expression names the parameter at fault.",
      ],
      features: ["op:sql-export"],
      fixtures: ["data"],
      test: async ctx => {
        const r = await ctx.fns.kickOff([
          {
            name: "subject",
            part: [
              { name: "name", valueString: "x" },
              {
                name: "subjectReference",
                valueReference: { reference: "ViewDefinition/ftsof-patients" },
              },
            ],
          },
          { name: "patient", valueReference: { reference: "Patient/ftsof-nobody" } },
        ]);
        ctx.match(r, {
          status: 400,
          body: {
            resourceType: "OperationOutcome",
            issue: ctx.is.contains({ code: "not-found", expression: ctx.is.contains("patient") }),
          },
        });
      },
    },

    // ---------------------------------------------------------------- subjects that cannot be processed
    "export-sql-syntax-error": {
      title:
        "a SQL syntax error in a subject is rejected at kick-off with 422 invalid naming subject",
      spec: "OperationDefinition-SQLExport.html#timing-of-rejection",
      quote: [
        "Invalid requests are rejected synchronously at kick-off - bad or unsupported parameters, authorisation failures, unresolvable subjects, unresolvable dependencies and unmatched context entries alike. Rejection is never deferred to the status URL.",
        {
          spec: "OperationDefinition-SQLExport.html#rejected-requests",
          text: "422 Unprocessable Entity | invalid | subject | A conformant subject that cannot be processed, such as an SQL syntax error or an invalid FHIRPath expression",
        },
      ],
      features: ["op:sql-export"],
      fixtures: ["data"],
      test: async ctx => {
        const r = await ctx.fns.kickOff([
          {
            name: "subject",
            part: [
              {
                name: "subjectResource",
                resource: ctx.fns.sqlQuery("SELEC nope FROM pts", [
                  {
                    resource: "http://fhirtone.dev/sof/ViewDefinition/ftsof-patients",
                    label: "pts",
                  },
                ]),
              },
            ],
          },
        ]);
        ctx.match(r, {
          status: 422,
          body: {
            resourceType: "OperationOutcome",
            issue: ctx.is.contains({ code: "invalid", expression: ctx.is.contains(/^subject\b/) }),
          },
        });
      },
    },
    "export-fhirpath-error": {
      title:
        "an invalid FHIRPath expression in a ViewDefinition subject is rejected at kick-off with 422 invalid naming subject",
      spec: "OperationDefinition-SQLExport.html#timing-of-rejection",
      quote: [
        "Invalid requests are rejected synchronously at kick-off - bad or unsupported parameters, authorisation failures, unresolvable subjects, unresolvable dependencies and unmatched context entries alike. Rejection is never deferred to the status URL.",
        {
          spec: "OperationDefinition-SQLExport.html#rejected-requests",
          text: "422 Unprocessable Entity | invalid | subject | A conformant subject that cannot be processed, such as an SQL syntax error or an invalid FHIRPath expression",
        },
      ],
      features: ["op:sql-export"],
      test: async ctx => {
        const r = await ctx.fns.kickOff([
          {
            name: "subject",
            part: [
              {
                name: "subjectResource",
                resource: {
                  resourceType: "ViewDefinition",
                  status: "active",
                  resource: "Patient",
                  select: [{ column: [{ name: "id", path: "id.(((", type: "id" }] }],
                },
              },
            ],
          },
        ]);
        ctx.match(r, {
          status: 422,
          body: {
            resourceType: "OperationOutcome",
            issue: ctx.is.contains({ code: "invalid", expression: ctx.is.contains(/^subject\b/) }),
          },
        });
      },
    },

    // ---------------------------------------------------------------- several problems, colliding names
    "export-name-collision": {
      title:
        "[exp-13] two subject repetitions with the same output name are 400 invalid naming subject",
      spec: "OperationDefinition-SQLExport.html#output-name-clarification",
      quote: [
        "Output names SHALL be unique across the job.",
        "A request in which two subject repetitions would produce the same output.name is rejected with 400 Bad Request and an OperationOutcome whose expression names subject, because manifest entries a client cannot tell apart are of no use to it.",
      ],
      features: ["op:sql-export"],
      fixtures: ["data"],
      test: async ctx => {
        const r = await ctx.fns.kickOff([
          {
            name: "subject",
            part: [
              { name: "name", valueString: "demographics" },
              {
                name: "subjectReference",
                valueReference: { reference: "ViewDefinition/ftsof-patients" },
              },
            ],
          },
          {
            name: "subject",
            part: [
              { name: "name", valueString: "demographics" },
              {
                name: "subjectReference",
                valueReference: { reference: "ViewDefinition/ftsof-obs" },
              },
            ],
          },
        ]);
        ctx.match(r, {
          status: 400,
          body: {
            resourceType: "OperationOutcome",
            issue: ctx.is.contains({ code: "invalid", expression: ctx.is.contains(/^subject\b/) }),
          },
        });
      },
    },
    "export-several-subject-errors": {
      title:
        "[exp-17] problems in two subjects are reported together in one OperationOutcome, one issue each",
      spec: "OperationDefinition-SQLExport.html#rejected-requests",
      quote:
        "A job carries several subjects, so servers SHOULD validate all of them before starting the export and report every problem in one OperationOutcome, rather than failing on the first:",
      features: ["op:sql-export"],
      test: async ctx => {
        // subject[0]: a canonical nothing resolves (404 not-found); subject[1]: a Library that is no SQL artefact (422 invalid)
        const r = await ctx.fns.kickOff([
          {
            name: "subject",
            part: [
              {
                name: "subjectCanonical",
                valueCanonical: "http://fhirtone.dev/sof/ViewDefinition/ftsof-nope",
              },
            ],
          },
          {
            name: "subject",
            part: [
              {
                name: "subjectResource",
                resource: { resourceType: "Library", status: "active", type: { coding: [] } },
              },
            ],
          },
        ]);
        // which status the combined rejection takes is not settled (the spec's example says 400, the table 404 / 422);
        // one not-found and one invalid issue, each naming subject
        ctx.match(r, {
          status: ctx.is.OneOf(400, 404, 422),
          body: {
            resourceType: "OperationOutcome",
            issue: ctx.is.unordered([
              { code: "invalid", expression: ctx.is.contains(/^subject\b/) },
              { code: "not-found", expression: ctx.is.contains(/^subject\b/) },
            ]),
          },
        });
      },
    },

    // ---------------------------------------------------------------- supporting artefacts (context)
    "export-context-unmatched": {
      title:
        "a context entry matching no dependency of any subject is 400 invalid naming context and identifying the entry",
      spec: "operations-common.html#context-errors",
      quote: [
        "400 Bad Request | A ViewDefinition or SQLView context entry matching no dependency of any subject in the job",
        "Every such response carries an OperationOutcome identifying the offending resource or the unresolved canonical URL.",
      ],
      features: ["op:sql-export"],
      fixtures: ["data"],
      test: async ctx => {
        // Library/ftsof-count depends on ViewDefinition/ftsof-patients; this entry's url (a typo) matches nothing
        const r = await ctx.fns.kickOff([
          {
            name: "subject",
            part: [
              { name: "name", valueString: "count" },
              { name: "subjectReference", valueReference: { reference: "Library/ftsof-count" } },
            ],
          },
          {
            name: "context",
            resource: {
              resourceType: "ViewDefinition",
              url: "http://fhirtone.dev/sof/ViewDefinition/ftsof-patient-veiw",
              status: "active",
              resource: "Patient",
              select: [{ column: [{ name: "id", path: "getResourceKey()", type: "id" }] }],
            },
          },
        ]);
        ctx.match(r, {
          status: 400,
          text: /http:\/\/fhirtone\.dev\/sof\/ViewDefinition\/ftsof-patient-veiw/,
          body: {
            resourceType: "OperationOutcome",
            issue: ctx.is.contains({ code: "invalid", expression: ctx.is.contains("context") }),
          },
        });
      },
    },
    "export-dependency-missing": {
      title:
        "a dependency neither supplied as context nor resolvable by the server is rejected at kick-off with 404 not-found",
      spec: "operations-common.html#context-errors",
      quote:
        "404 Not Found | A dependency neither supplied as a context entry nor resolvable by the server",
      features: ["op:sql-export"],
      test: async ctx => {
        const r = await ctx.fns.kickOff([
          {
            name: "subject",
            part: [
              { name: "name", valueString: "ghost" },
              {
                name: "subjectResource",
                resource: ctx.fns.sqlQuery("SELECT COUNT(*) AS n FROM ghost", [
                  {
                    resource: "http://fhirtone.dev/sof/ViewDefinition/ftsof-ghost",
                    label: "ghost",
                  },
                ]),
              },
            ],
          },
        ]);
        ctx.match(r, {
          status: 404,
          body: { resourceType: "OperationOutcome", issue: ctx.is.contains({ code: "not-found" }) },
        });
      },
    },
  },
});
