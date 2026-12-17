// SQL on FHIR v2 — $sql-export (OperationDefinition-SQLExport.html): the asynchronous job — kick-off, polling,
// manifest, downloads — naming outputs, filters, per-subject parameters, a shared context entry, cancellation.
// Rejected requests are in export-errors.ts. Ported in part from sql-on-fhir.js
// sof-js/tests/server/sqlExport.test.js (John Grimes, MIT).
//
// Each test is written out: the job's Parameters as they go over the wire and the expected answers in ctx.match.
// ctx.fns.exportRun(parameter, headers?) is the whole asynchronous flow: POST [base]/$sql-export with Prefer:
// respond-async and { resourceType: "Parameters", parameter } (asserts 202 + Content-Location), GET the status URL
// until 303 + Location, GET the manifest (asserts 200, status completed); it returns { accepted, statusUrl,
// resultUrl, manifest, outputs }. ctx.fns.outputUrl(outputs, name) is the location of the output with that name;
// ctx.fns.download(url) GETs it with its body parsed by its Content-Type (json, ndjson → rows; csv → row objects).
//
// Data: data/sof.ndjson — patients, observations, groups, ViewDefinitions and SQLQuery Libraries, all ids "ftsof-",
// so the views only see our rows even on a server full of other data:
//   Patient ftsof-p1 male, ftsof-p2 female, ftsof-p3 female; Observation ftsof-o1 → p1, ftsof-o2 and ftsof-o3 → p2,
//   ftsof-o4 → p3
//   ViewDefinition/ftsof-patients (name ftsof_patients, url http://fhirtone.dev/sof/ViewDefinition/ftsof-patients):
//   id, gender, birth_date; ViewDefinition/ftsof-obs: id, patient, value
//   Library/ftsof-count: SELECT gender, COUNT(*) AS n FROM pts GROUP BY gender ORDER BY gender (pts = ftsof-patients)
//   Library/ftsof-by-gender: SELECT id FROM pts WHERE gender = :gender ORDER BY id (gender: string)
import { suite } from "../suite";

export default suite.defineCase({
  title: "$sql-export",
  spec: "OperationDefinition-SQLExport.html",
  quote:
    "Export one or more subjects - ViewDefinitions, SQLQuery Libraries and SQLView Libraries, in any mixture - as a single asynchronous job, using the FHIR Asynchronous Interaction Request Pattern.",

  fixtures: {
    data: {
      title: "ftsof-* patients, observations, groups, views, libraries",
      import: ["data/sof.ndjson"],
    },
  },

  tests: {
    // ---------------------------------------------------------------- asynchronous pattern
    "export-flow": {
      title: "[exp-1] kick-off 202 + Content-Location → poll → 303 → manifest → download",
      spec: "OperationDefinition-SQLExport.html#asynchronous-pattern",
      quote: [
        "Server responds with 202 Accepted while export is in progress (MAY include interim results)",
        "Once the export has finished (successfully or not), the status poll returns 303 See Other with a Location header carrying the result URL and an empty body",
        "Client downloads the exported files from the output.location URLs in the manifest",
      ],
      features: ["op:sql-export"],
      fixtures: ["data"],
      timeoutMs: 60_000,
      test: async ctx => {
        const { outputs } = await ctx.fns.exportRun([
          {
            name: "subject",
            part: [
              { name: "name", valueString: "patients" },
              {
                name: "subjectReference",
                valueReference: { reference: "ViewDefinition/ftsof-patients" },
              },
            ],
          },
          { name: "_format", valueCode: "csv" },
        ]);
        ctx.match(outputs, ctx.is.length(1));
        const file = await ctx.fns.download(ctx.fns.outputPart(outputs[0], "location", "valueUri"));
        // the header row first, in the view's column order
        ctx.match(file, {
          status: 200,
          headers: { "content-type": /text\/csv/ },
          text: /^\s*id,gender,birth_date(\r?\n|$)/,
        });
      },
    },

    // ---------------------------------------------------------------- one job, one snapshot
    "export-mixed-job": {
      title:
        "[exp-3] [exp-25] [com-19] mixed job: three naming forms, one output per subject, the manifest's identifiers, a csv download, the manifest fetched again",
      spec: "OperationDefinition-SQLExport.html#output-parameters",
      quote: [
        {
          spec: "OperationDefinition-SQLExport.html#one-snapshot",
          text: "Neither the order of the output entries in the manifest nor the order in which subjects are computed is guaranteed, and servers MAY compute subjects in parallel.",
        },
        "exportId | string | 1 | 1 | Server-generated export ID",
        "clientTrackingId | string | 0 | 1 | Client-provided tracking ID (echoed from input if provided)",
        {
          spec: "operations-common.html#asynchronous-delivery",
          text: "An informative Parameters body MAY be included.",
        },
        {
          spec: "OperationDefinition-SQLExport.html#operation-flow",
          text: "Servers SHOULD support multiple retrievals of the result",
        },
      ],
      features: ["op:sql-export"],
      fixtures: ["data"],
      timeoutMs: 60_000,
      test: async ctx => {
        const { accepted, statusUrl, resultUrl, manifest, outputs } = await ctx.fns.exportRun([
          { name: "clientTrackingId", valueString: "ftsof-job-1" },
          {
            name: "subject",
            part: [
              { name: "name", valueString: "demographics" },
              {
                name: "subjectCanonical",
                valueCanonical: "http://fhirtone.dev/sof/ViewDefinition/ftsof-patients",
              },
            ],
          },
          {
            name: "subject",
            part: [
              { name: "name", valueString: "obs" },
              {
                name: "subjectReference",
                valueReference: { reference: "ViewDefinition/ftsof-obs" },
              },
            ],
          },
          {
            name: "subject",
            part: [
              { name: "name", valueString: "count" },
              {
                name: "subjectResource",
                resource: ctx.fns.sqlQuery("SELECT COUNT(*) AS n FROM pts", [
                  {
                    resource: "http://fhirtone.dev/sof/ViewDefinition/ftsof-patients",
                    label: "pts",
                  },
                ]),
              },
            ],
          },
          { name: "_format", valueCode: "csv" },
        ]);
        // Output Parameters: exportId 1..1, clientTrackingId and _format echoed, the timing parameters optional but typed
        ctx.match(ctx.fns.param(manifest, "exportId"), { valueString: ctx.is.NotBlank });
        ctx.match(ctx.fns.param(manifest, "clientTrackingId"), { valueString: "ftsof-job-1" });
        ctx.match(
          ctx.fns.param(manifest, "_format"),
          ctx.is.oneOf(undefined, { valueCode: "csv" }),
        );
        ctx.match(
          ctx.fns.param(manifest, "exportStartTime"),
          ctx.is.oneOf(undefined, { valueInstant: ctx.is.Instant }),
        );
        ctx.match(
          ctx.fns.param(manifest, "exportEndTime"),
          ctx.is.oneOf(undefined, { valueInstant: ctx.is.Instant }),
        );
        ctx.match(
          ctx.fns.param(manifest, "exportDuration"),
          ctx.is.oneOf(undefined, { valueInteger: ctx.is.UnsignedInt }),
        );
        // one entry per subject, found by name: the manifest states no order (exp-3)
        ctx.match(
          outputs,
          ctx.is.unordered([
            { part: ctx.is.contains({ name: "name", valueString: "count" }) },
            { part: ctx.is.contains({ name: "name", valueString: "demographics" }) },
            { part: ctx.is.contains({ name: "name", valueString: "obs" }) },
          ]),
        );
        // the kick-off body is optional (com-19); when there is one, it describes this job (Operation Flow, step 2)
        if (accepted) {
          ctx.match(accepted, { resourceType: "Parameters" });
          ctx.match(
            ctx.fns.param(accepted, "status"),
            ctx.is.oneOf(undefined, { valueCode: "accepted" }),
          );
          ctx.match(
            ctx.fns.param(accepted, "location"),
            ctx.is.oneOf(undefined, { valueUri: statusUrl }),
          );
          ctx.match(
            ctx.fns.param(accepted, "exportId"),
            ctx.is.oneOf(undefined, {
              valueString: ctx.fns.param(manifest, "exportId")?.valueString,
            }),
          );
          ctx.match(
            ctx.fns.param(accepted, "clientTrackingId"),
            ctx.is.oneOf(undefined, { valueString: "ftsof-job-1" }),
          );
        }
        // the SQLQuery output is CSV with a header row; ftsof-* has three patients
        const file = await ctx.fns.download(ctx.fns.outputUrl(outputs, "count"));
        ctx.match(file, {
          status: 200,
          headers: { "content-type": /text\/csv/ },
          text: /^n\r?\n3(\r?\n)?$/,
          body: [{ n: "3" }],
        });
        // the manifest can be retrieved again (exp-25)
        const again = await ctx.fns.get({
          path: resultUrl,
          headers: { accept: "application/fhir+json" },
        });
        ctx.match(again, {
          status: 200,
          body: {
            resourceType: "Parameters",
            parameter: ctx.is.contains({
              name: "exportId",
              valueString: ctx.fns.param(manifest, "exportId")?.valueString,
            }),
          },
        });
      },
    },
    "export-filter": {
      title: "[exp-2] filters apply to every subject of the job",
      spec: "OperationDefinition-SQLExport.html#filtering",
      quote: [
        {
          spec: "OperationDefinition-SQLExport.html#one-snapshot",
          text: "The server SHALL compute every subject in the job against a single consistent view of the data.",
        },
        "patient, group and _since restrict the data every subject in the job sees.",
      ],
      features: ["op:sql-export"],
      fixtures: ["data"],
      timeoutMs: 60_000,
      test: async ctx => {
        const { outputs } = await ctx.fns.exportRun([
          {
            name: "subject",
            part: [
              { name: "name", valueString: "obs" },
              {
                name: "subjectReference",
                valueReference: { reference: "ViewDefinition/ftsof-obs" },
              },
            ],
          },
          { name: "patient", valueReference: { reference: "Patient/ftsof-p2" } },
        ]);
        const file = await ctx.fns.download(ctx.fns.outputPart(outputs[0], "location", "valueUri"));
        ctx.match(file, { body: ctx.is.unordered([{ id: "ftsof-o2" }, { id: "ftsof-o3" }]) });
      },
    },
    "export-filter-every-subject": {
      title:
        "[com-9] one patient filter narrows a ViewDefinition subject and the tables of a SQLQuery subject in the same job",
      spec: "operations-common.html#filtering",
      quote: [
        {
          spec: "operations-common.html#patient-filter",
          text: "When provided, the server SHALL NOT return resources in the patient compartments belonging to patients outside of this list.",
        },
        {
          spec: "OperationDefinition-SQLExport.html#filtering",
          text: "Where a subject is a SQLQuery or SQLView, that means it applies to the resources feeding that subject's dependency views, before the SQL executes: the SQL sees tables already narrowed to the requested scope, rather than being expected to express the filter itself.",
        },
      ],
      features: ["op:sql-export"],
      fixtures: ["data"],
      timeoutMs: 60_000,
      test: async ctx => {
        const { outputs } = await ctx.fns.exportRun([
          {
            name: "subject",
            part: [
              { name: "name", valueString: "demo" },
              {
                name: "subjectReference",
                valueReference: { reference: "ViewDefinition/ftsof-patients" },
              },
            ],
          },
          {
            name: "subject",
            part: [
              { name: "name", valueString: "count" },
              { name: "subjectReference", valueReference: { reference: "Library/ftsof-count" } },
            ],
          },
          { name: "patient", valueReference: { reference: "Patient/ftsof-p1" } },
          { name: "_format", valueCode: "json" },
        ]);
        ctx.match(await ctx.fns.download(ctx.fns.outputUrl(outputs, "demo")), {
          body: ctx.is.unordered([{ id: "ftsof-p1" }]),
        });
        // the SQL runs on tables already narrowed to ftsof-p1 (male): one group, count 1
        ctx.match(await ctx.fns.download(ctx.fns.outputUrl(outputs, "count")), {
          body: ctx.is.unordered([{ gender: "male", n: 1 }]),
        });
      },
    },
    "export-context-shared": {
      title:
        "a context entry is supplied once for the job, serves every subject depending on it, and has no output entry",
      spec: "OperationDefinition-SQLExport.html#one-snapshot",
      quote: [
        "A canonical URL appearing as a dependency of more than one subject is resolved once for the job, and every subject depending on it sees the same resolved artefact; see Supporting artefacts.",
        "A context entry is a supporting artefact rather than a subject, so it never produces one.",
      ],
      features: ["op:sql-export"],
      fixtures: ["data"],
      timeoutMs: 60_000,
      test: async ctx => {
        const { outputs } = await ctx.fns.exportRun([
          {
            name: "subject",
            part: [
              { name: "name", valueString: "a" },
              {
                name: "subjectResource",
                resource: ctx.fns.sqlQuery("SELECT COUNT(*) AS n FROM c", [
                  {
                    resource: "http://fhirtone.dev/sof/ViewDefinition/ftsof-shared-cohort",
                    label: "c",
                  },
                ]),
              },
            ],
          },
          {
            name: "subject",
            part: [
              { name: "name", valueString: "b" },
              {
                name: "subjectResource",
                resource: ctx.fns.sqlQuery("SELECT MIN(id) AS first_id FROM c", [
                  {
                    resource: "http://fhirtone.dev/sof/ViewDefinition/ftsof-shared-cohort",
                    label: "c",
                  },
                ]),
              },
            ],
          },
          {
            name: "context",
            resource: {
              resourceType: "ViewDefinition",
              url: "http://fhirtone.dev/sof/ViewDefinition/ftsof-shared-cohort",
              status: "active",
              resource: "Patient",
              where: [{ path: "id.startsWith('ftsof-')" }],
              select: [{ column: [{ name: "id", path: "getResourceKey()", type: "id" }] }],
            },
          },
          { name: "_format", valueCode: "json" },
        ]);
        // two outputs, one per subject; none for the context entry
        ctx.match(
          outputs,
          ctx.is.unordered([
            { part: ctx.is.contains({ name: "name", valueString: "a" }) },
            { part: ctx.is.contains({ name: "name", valueString: "b" }) },
          ]),
        );
        ctx.match(await ctx.fns.download(ctx.fns.outputUrl(outputs, "a")), {
          body: ctx.is.unordered([{ n: 3 }]),
        });
        ctx.match(await ctx.fns.download(ctx.fns.outputUrl(outputs, "b")), {
          body: ctx.is.unordered([{ first_id: "ftsof-p1" }]),
        });
      },
    },

    // ---------------------------------------------------------------- format
    "export-default-ndjson": {
      title:
        "[exp-6] [com-4] no _format → ndjson files (application/x-ndjson), irrespective of Accept",
      spec: "OperationDefinition-SQLExport.html#format-parameter-clarification",
      quote: [
        "If _format is omitted, the server SHALL produce the export output in ndjson format, irrespective of Accept.",
        {
          spec: "operations-common.html#output-formats",
          text: "the server SHALL use ndjson, irrespective of Accept.",
        },
      ],
      features: ["op:sql-export"],
      fixtures: ["data"],
      timeoutMs: 60_000,
      test: async ctx => {
        const { manifest, outputs } = await ctx.fns.exportRun(
          [
            {
              name: "subject",
              part: [
                { name: "name", valueString: "patients" },
                {
                  name: "subjectReference",
                  valueReference: { reference: "ViewDefinition/ftsof-patients" },
                },
              ],
            },
          ],
          { accept: "text/csv, application/fhir+json" },
        );
        // the manifest's _format is optional; when echoed it names the format actually produced
        ctx.match(
          ctx.fns.param(manifest, "_format"),
          ctx.is.oneOf(undefined, { valueCode: "ndjson" }),
        );
        const file = await ctx.fns.download(ctx.fns.outputUrl(outputs, "patients"));
        ctx.match(file, {
          status: 200,
          headers: { "content-type": /application\/x-ndjson/ },
          body: ctx.is.unordered([{ id: "ftsof-p1" }, { id: "ftsof-p2" }, { id: "ftsof-p3" }]),
        });
      },
    },

    // ---------------------------------------------------------------- parameter passing
    "export-parameters": {
      title: "per-subject parameters bind to the SQLQuery of their own subject only",
      spec: "OperationDefinition-SQLExport.html#parameter-passing",
      quote:
        "Binding is per subject because one job may carry several subjects, each declaring its own parameters, so a single top-level set would be ambiguous across them.",
      features: ["op:sql-export"],
      fixtures: ["data"],
      timeoutMs: 60_000,
      test: async ctx => {
        // Library/ftsof-by-gender: SELECT id FROM pts WHERE gender = :gender ORDER BY id - twice in one job, bound differently
        const { outputs } = await ctx.fns.exportRun([
          {
            name: "subject",
            part: [
              { name: "name", valueString: "females" },
              {
                name: "subjectReference",
                valueReference: { reference: "Library/ftsof-by-gender" },
              },
              {
                name: "parameters",
                resource: {
                  resourceType: "Parameters",
                  parameter: [{ name: "gender", valueString: "female" }],
                },
              },
            ],
          },
          {
            name: "subject",
            part: [
              { name: "name", valueString: "males" },
              {
                name: "subjectReference",
                valueReference: { reference: "Library/ftsof-by-gender" },
              },
              {
                name: "parameters",
                resource: {
                  resourceType: "Parameters",
                  parameter: [{ name: "gender", valueString: "male" }],
                },
              },
            ],
          },
          { name: "_format", valueCode: "json" },
        ]);
        // ORDER BY id: the order is the query's
        ctx.match(await ctx.fns.download(ctx.fns.outputUrl(outputs, "females")), {
          body: [{ id: "ftsof-p2" }, { id: "ftsof-p3" }],
        });
        ctx.match(await ctx.fns.download(ctx.fns.outputUrl(outputs, "males")), {
          body: [{ id: "ftsof-p1" }],
        });
      },
    },

    // ---------------------------------------------------------------- output names
    "export-names": {
      title: "[exp-10] [exp-13] output name is the subject's name; names unique across the job",
      spec: "OperationDefinition-SQLExport.html#output-name-clarification",
      quote: [
        "If a name was supplied in that subject repetition, the server SHOULD use it",
        "Output names SHALL be unique across the job.",
      ],
      features: ["op:sql-export"],
      fixtures: ["data"],
      timeoutMs: 60_000,
      test: async ctx => {
        const { outputs } = await ctx.fns.exportRun([
          {
            name: "subject",
            part: [
              { name: "name", valueString: "pts_a" },
              {
                name: "subjectReference",
                valueReference: { reference: "ViewDefinition/ftsof-patients" },
              },
            ],
          },
          {
            name: "subject",
            part: [
              { name: "name", valueString: "counts" },
              { name: "subjectReference", valueReference: { reference: "Library/ftsof-count" } },
            ],
          },
        ]);
        ctx.match(
          outputs,
          ctx.is.unordered([
            { part: ctx.is.contains({ name: "name", valueString: "counts" }) },
            { part: ctx.is.contains({ name: "name", valueString: "pts_a" }) },
          ]),
        );
      },
    },
    "export-name-from-subject": {
      title: "[exp-11] without a name part the output may take the subject's own name element",
      spec: "OperationDefinition-SQLExport.html#output-name-clarification",
      quote: "Otherwise, the server MAY use the subject's own name element",
      features: ["op:sql-export"],
      fixtures: ["data"],
      timeoutMs: 60_000,
      test: async ctx => {
        // ViewDefinition/ftsof-patients has name "ftsof_patients"
        const { outputs } = await ctx.fns.exportRun([
          {
            name: "subject",
            part: [
              {
                name: "subjectReference",
                valueReference: { reference: "ViewDefinition/ftsof-patients" },
              },
            ],
          },
        ]);
        ctx.match(outputs, ctx.is.length(1));
        ctx.match(outputs, [
          { part: ctx.is.contains({ name: "name", valueString: ctx.is.NotBlank }) },
        ]);
        const name = ctx.fns.outputPart(outputs[0], "name", "valueString");
        if (name !== "ftsof_patients")
          ctx.unsupported(
            `the output is named "${name}", not after the subject's name element (MAY)`,
          );
      },
    },
    "export-name-generated": {
      title:
        "[exp-12] a subject with neither a name part nor a name element still gets a non-empty output name",
      spec: "OperationDefinition-SQLExport.html#output-name-clarification",
      quote:
        "If neither is available, the server SHALL generate a unique identifier for the output",
      features: ["op:sql-export"],
      fixtures: ["data"],
      timeoutMs: 60_000,
      test: async ctx => {
        // no name element: there is nothing to borrow, so the server SHALL generate an identifier
        const { outputs } = await ctx.fns.exportRun([
          {
            name: "subject",
            part: [
              {
                name: "subjectResource",
                resource: {
                  resourceType: "ViewDefinition",
                  status: "active",
                  resource: "Patient",
                  where: [{ path: "id.startsWith('ftsof-')" }],
                  select: [{ column: [{ name: "id", path: "getResourceKey()", type: "id" }] }],
                },
              },
            ],
          },
        ]);
        ctx.match(outputs, ctx.is.length(1));
        ctx.match(outputs, [
          { part: ctx.is.contains({ name: "name", valueString: ctx.is.NotBlank }) },
        ]);
        ctx.match(outputs, [
          { part: ctx.is.contains({ name: "location", valueUri: ctx.is.NotBlank }) },
        ]);
      },
    },
    "export-name-job": {
      title:
        '[exp-10] an output named "job" is an ordinary output: its file holds that subject\'s rows',
      spec: "OperationDefinition-SQLExport.html#output-name-clarification",
      quote: "If a name was supplied in that subject repetition, the server SHOULD use it",
      features: ["op:sql-export"],
      fixtures: ["data"],
      timeoutMs: 60_000,
      test: async ctx => {
        // a server keeping its own job record next to the files must not let an output called "job" overwrite it
        const { outputs } = await ctx.fns.exportRun([
          {
            name: "subject",
            part: [
              { name: "name", valueString: "job" },
              { name: "subjectReference", valueReference: { reference: "Library/ftsof-count" } },
            ],
          },
          { name: "_format", valueCode: "json" },
        ]);
        // Library/ftsof-count orders by gender
        ctx.match(await ctx.fns.download(ctx.fns.outputUrl(outputs, "job")), {
          status: 200,
          body: [
            { gender: "female", n: 2 },
            { gender: "male", n: 1 },
          ],
        });
      },
    },

    // ---------------------------------------------------------------- cancellation
    "export-cancel": {
      title: "[exp-22] DELETE on the status URL is 202 Accepted; later polls are 404",
      spec: "OperationDefinition-SQLExport.html#operation-flow",
      quote: [
        "Servers SHOULD support export cancellation via DELETE request to the status URL:",
        "Server responds with 202 Accepted",
        "Subsequent status requests return 404 Not Found",
      ],
      features: ["op:sql-export"],
      fixtures: ["data"],
      test: async ctx => {
        const k = await ctx.fns.kickOff([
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
        ]);
        ctx.match(k, { status: 202, headers: { "content-location": ctx.is.String } });
        const status = ctx.fns.string(k.headers.get("content-location"));
        // Operation Flow, step 6 and the Flow Status Codes table: cancellation accepted is 202
        ctx.match(await ctx.server.fetch(status, { method: "DELETE" }), { status: 202 });
        ctx.match(await ctx.server.fetch(status, { redirect: "manual" }), { status: 404 });
      },
    },
  },
});
