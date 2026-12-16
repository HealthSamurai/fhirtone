// SQL on FHIR v2 — $sql-export (OperationDefinition-SQLExport.html): the asynchronous job — kick-off, polling,
// manifest, downloads — naming outputs, filters, per-subject parameters, a shared context entry, cancellation.
// Rejected requests are in export-errors.ts. Ported in part from sql-on-fhir.js
// sof-js/tests/server/sqlExport.test.js (John Grimes, MIT).
//
// Data: data/sof.ndjson — patients, observations, groups, ViewDefinitions and SQLQuery Libraries, all ids "ftsof-",
// so the views only see our rows even on a server full of other data.
import { suite } from "../suite";
import { U, VD, sqlQuery } from "../lib";

export default suite.defineCase({
  title: "$sql-export",
  spec: "OperationDefinition-SQLExport.html",

  fixtures: {
    data: { title: "ftsof-* patients, observations, groups, views, libraries", import: ["data/sof.ndjson"] },
  },

  tests: {
    // ---------------------------------------------------------------- the asynchronous flow
    "export-flow": {
      title: "[exp-1] kick-off 202 + Content-Location → poll → 303 → manifest → download",
      features: ["op:sql-export"], fixtures: ["data"],
      timeoutMs: 60_000,
      test: async ctx => {
        const outputs = await ctx.fns.exportJob([ctx.fns.subject("patients", VD), { name: "_format", valueCode: "csv" }]);
        ctx.expect(outputs).toHaveLength(1);
        const loc = ctx.fns.outputPart(outputs[0], "location", "valueUri");
        const file = await ctx.server.fetch(loc, { headers: { accept: "*/*" } });
        ctx.match(file, { status: 200, headers: { "content-type": /text\/csv/ } });
        ctx.expect((await file.text()).trim().split(/\r?\n/)[0]).toBe("id,gender,birth_date");
      },
    },
    "export-mixed-job": {
      title: "[exp-3] [exp-25] [com-19] mixed job: three naming forms, one output per subject, the manifest's identifiers, a csv download, the manifest fetched again",
      spec: "OperationDefinition-SQLExport.html#output-parameters",
      features: ["op:sql-export"], fixtures: ["data"],
      timeoutMs: 60_000,
      data: {
        clientTrackingId: "ftsof-job-1",
        count: sqlQuery("SELECT COUNT(*) AS n FROM pts", [{ resource: `${U}/ViewDefinition/ftsof-patients`, label: "pts" }]),
      },
      test: async ctx => {
        const { clientTrackingId, count } = ctx.test.data;
        const { accepted, statusUrl, resultUrl, manifest, outputs } = await ctx.fns.exportRun([
          { name: "clientTrackingId", valueString: clientTrackingId },
          { name: "subject", part: [{ name: "name", valueString: "demographics" }, { name: "subjectCanonical", valueCanonical: `${U}/ViewDefinition/ftsof-patients` }] },
          { name: "subject", part: [{ name: "name", valueString: "obs" }, { name: "subjectReference", valueReference: { reference: "ViewDefinition/ftsof-obs" } }] },
          { name: "subject", part: [{ name: "name", valueString: "count" }, { name: "subjectResource", resource: count }] },
          { name: "_format", valueCode: "csv" },
        ]);
        // Output Parameters: exportId 1..1, clientTrackingId and _format echoed, the timing parameters optional but typed
        ctx.match(ctx.fns.param(manifest, "exportId"), { valueString: ctx.is.NotBlank });
        ctx.match(ctx.fns.param(manifest, "clientTrackingId"), { valueString: clientTrackingId });
        ctx.match(ctx.fns.param(manifest, "_format"), ctx.is.oneOf(undefined, { valueCode: "csv" }));
        ctx.match(ctx.fns.param(manifest, "exportStartTime"), ctx.is.oneOf(undefined, { valueInstant: ctx.is.Instant }));
        ctx.match(ctx.fns.param(manifest, "exportEndTime"), ctx.is.oneOf(undefined, { valueInstant: ctx.is.Instant }));
        ctx.match(ctx.fns.param(manifest, "exportDuration"), ctx.is.oneOf(undefined, { valueInteger: ctx.is.UnsignedInt }));
        // one entry per subject, found by name: the manifest states no order (exp-3)
        ctx.expect(outputs.map(o => ctx.fns.outputPart(o, "name", "valueString")).sort()).toEqual(["count", "demographics", "obs"]);
        // the kick-off body is optional (com-19); when there is one, it describes this job (Operation Flow, step 2)
        if (accepted) {
          ctx.match(accepted, { resourceType: "Parameters" });
          ctx.match(ctx.fns.param(accepted, "status"), ctx.is.oneOf(undefined, { valueCode: "accepted" }));
          ctx.match(ctx.fns.param(accepted, "location"), ctx.is.oneOf(undefined, { valueUri: statusUrl }));
          ctx.match(ctx.fns.param(accepted, "exportId"), ctx.is.oneOf(undefined, { valueString: ctx.fns.param(manifest, "exportId")?.valueString }));
          ctx.match(ctx.fns.param(accepted, "clientTrackingId"), ctx.is.oneOf(undefined, { valueString: clientTrackingId }));
        }
        // the SQLQuery output is CSV with a header row; ftsof-* has three patients
        const file = await ctx.fns.download(ctx.fns.outputUrl(outputs, "count"));
        ctx.match(file, { status: 200, headers: { "content-type": /text\/csv/ } });
        ctx.expect(ctx.fns.csvRows(file.text)).toEqual([["n"], ["3"]]);
        // the manifest can be retrieved again (exp-25)
        const again = await ctx.server.request("GET", resultUrl);
        ctx.match(again, { status: 200, body: { resourceType: "Parameters", parameter: ctx.is.contains({ name: "exportId", valueString: ctx.fns.param(manifest, "exportId")?.valueString }) } });
      },
    },

    // ---------------------------------------------------------------- formats
    "export-default-ndjson": {
      title: "[exp-6] [com-4] no _format → ndjson files (application/x-ndjson), irrespective of Accept",
      spec: "OperationDefinition-SQLExport.html#format-parameter-clarification",
      features: ["op:sql-export"], fixtures: ["data"],
      timeoutMs: 60_000,
      test: async ctx => {
        const { manifest, outputs } = await ctx.fns.exportRun([ctx.fns.subject("patients", VD)], { accept: "text/csv, application/fhir+json" });
        // the manifest's _format is optional; when echoed it names the format actually produced
        ctx.match(ctx.fns.param(manifest, "_format"), ctx.is.oneOf(undefined, { valueCode: "ndjson" }));
        const file = await ctx.fns.download(ctx.fns.outputUrl(outputs, "patients"));
        ctx.match(file, { status: 200, headers: { "content-type": /application\/x-ndjson/ } });
        ctx.expect(ctx.fns.ids(ctx.fns.ndjson(file.text))).toEqual(["ftsof-p1", "ftsof-p2", "ftsof-p3"]);
      },
    },

    // ---------------------------------------------------------------- output names
    "export-names": {
      title: "[exp-10] [exp-13] output name is the subject's name; names unique across the job",
      features: ["op:sql-export"], fixtures: ["data"],
      timeoutMs: 60_000,
      test: async ctx => {
        const outputs = await ctx.fns.exportJob([ctx.fns.subject("pts_a", VD), ctx.fns.subject("counts", "Library/ftsof-count")]);
        const names = outputs.map(o => ctx.fns.outputPart(o, "name", "valueString")).sort();
        ctx.expect(names).toEqual(["counts", "pts_a"]);
      },
    },
    "export-name-from-subject": {
      title: "[exp-11] without a name part the output may take the subject's own name element",
      spec: "OperationDefinition-SQLExport.html#output-name-clarification",
      features: ["op:sql-export"], fixtures: ["data"],
      timeoutMs: 60_000,
      test: async ctx => {
        // ViewDefinition/ftsof-patients has name "ftsof_patients"
        const { outputs } = await ctx.fns.exportRun([{ name: "subject", part: [{ name: "subjectReference", valueReference: { reference: VD } }] }]);
        ctx.expect(outputs).toHaveLength(1);
        ctx.match(outputs[0], { part: ctx.is.contains({ name: "name", valueString: ctx.is.NotBlank }) });
        const name = ctx.fns.outputPart(outputs[0], "name", "valueString");
        if (name !== "ftsof_patients") ctx.unsupported(`the output is named "${name}", not after the subject's name element (MAY)`);
      },
    },
    "export-name-generated": {
      title: "[exp-12] a subject with neither a name part nor a name element still gets a non-empty output name",
      spec: "OperationDefinition-SQLExport.html#output-name-clarification",
      features: ["op:sql-export"], fixtures: ["data"],
      timeoutMs: 60_000,
      data: {
        // no name element: there is nothing to borrow, so the server SHALL generate an identifier
        view: {
          resourceType: "ViewDefinition", status: "active", resource: "Patient",
          where: [{ path: "id.startsWith('ftsof-')" }],
          select: [{ column: [{ name: "id", path: "getResourceKey()", type: "id" }] }],
        },
      },
      test: async ctx => {
        const { outputs } = await ctx.fns.exportRun([{ name: "subject", part: [{ name: "subjectResource", resource: ctx.test.data.view }] }]);
        ctx.expect(outputs).toHaveLength(1);
        ctx.match(outputs[0], { part: ctx.is.contains({ name: "name", valueString: ctx.is.NotBlank }) });
        ctx.match(outputs[0], { part: ctx.is.contains({ name: "location", valueUri: ctx.is.NotBlank }) });
      },
    },
    "export-name-job": {
      title: "[exp-10] an output named \"job\" is an ordinary output: its file holds that subject's rows",
      spec: "OperationDefinition-SQLExport.html#output-name-clarification",
      features: ["op:sql-export"], fixtures: ["data"],
      timeoutMs: 60_000,
      test: async ctx => {
        // a server keeping its own job record next to the files must not let an output called "job" overwrite it
        const { outputs } = await ctx.fns.exportRun([ctx.fns.subject("job", "Library/ftsof-count"), { name: "_format", valueCode: "json" }]);
        const file = await ctx.fns.download(ctx.fns.outputUrl(outputs, "job"));
        ctx.match(file, { status: 200 });
        ctx.expect(ctx.fns.json(file.text)).toEqual([{ gender: "female", n: 2 }, { gender: "male", n: 1 }]);
      },
    },

    // ---------------------------------------------------------------- filters, parameters, context
    "export-filter": {
      title: "[exp-2] filters apply to every subject of the job",
      features: ["op:sql-export"], fixtures: ["data"],
      timeoutMs: 60_000,
      test: async ctx => {
        const outputs = await ctx.fns.exportJob([ctx.fns.subject("obs", "ViewDefinition/ftsof-obs"), { name: "patient", valueReference: { reference: "Patient/ftsof-p2" } }]);
        const loc = ctx.fns.outputPart(outputs[0], "location", "valueUri");
        const got = ctx.fns.ndjson(await (await ctx.server.fetch(loc, { headers: { accept: "*/*" } })).text());
        ctx.expect(ctx.fns.ids(got)).toEqual(["ftsof-o2", "ftsof-o3"]);
      },
    },
    "export-filter-every-subject": {
      title: "[com-9] one patient filter narrows a ViewDefinition subject and the tables of a SQLQuery subject in the same job",
      spec: "operations-common.html#filtering",
      features: ["op:sql-export"], fixtures: ["data"],
      timeoutMs: 60_000,
      test: async ctx => {
        const { outputs } = await ctx.fns.exportRun([
          ctx.fns.subject("demo", VD),
          ctx.fns.subject("count", "Library/ftsof-count"),
          { name: "patient", valueReference: { reference: "Patient/ftsof-p1" } },
          { name: "_format", valueCode: "json" },
        ]);
        ctx.expect(ctx.fns.ids(ctx.fns.json((await ctx.fns.download(ctx.fns.outputUrl(outputs, "demo"))).text))).toEqual(["ftsof-p1"]);
        // the SQL runs on tables already narrowed to ftsof-p1 (male): one group, count 1
        ctx.expect(ctx.fns.json((await ctx.fns.download(ctx.fns.outputUrl(outputs, "count"))).text)).toEqual([{ gender: "male", n: 1 }]);
      },
    },
    "export-parameters": {
      title: "per-subject parameters bind to the SQLQuery of their own subject only",
      spec: "OperationDefinition-SQLExport.html#parameter-passing",
      features: ["op:sql-export"], fixtures: ["data"],
      timeoutMs: 60_000,
      test: async ctx => {
        // Library/ftsof-by-gender: SELECT id FROM pts WHERE gender = :gender ORDER BY id - twice in one job, bound differently
        const { outputs } = await ctx.fns.exportRun([
          {
            name: "subject",
            part: [
              { name: "name", valueString: "females" },
              { name: "subjectReference", valueReference: { reference: "Library/ftsof-by-gender" } },
              { name: "parameters", resource: ctx.fns.P([{ name: "gender", valueString: "female" }]) },
            ],
          },
          {
            name: "subject",
            part: [
              { name: "name", valueString: "males" },
              { name: "subjectReference", valueReference: { reference: "Library/ftsof-by-gender" } },
              { name: "parameters", resource: ctx.fns.P([{ name: "gender", valueString: "male" }]) },
            ],
          },
          { name: "_format", valueCode: "json" },
        ]);
        ctx.expect(ctx.fns.json((await ctx.fns.download(ctx.fns.outputUrl(outputs, "females"))).text)).toEqual([{ id: "ftsof-p2" }, { id: "ftsof-p3" }]);
        ctx.expect(ctx.fns.json((await ctx.fns.download(ctx.fns.outputUrl(outputs, "males"))).text)).toEqual([{ id: "ftsof-p1" }]);
      },
    },
    "export-context-shared": {
      title: "a context entry is supplied once for the job, serves every subject depending on it, and has no output entry",
      spec: "OperationDefinition-SQLExport.html#one-snapshot",
      features: ["op:sql-export"], fixtures: ["data"],
      timeoutMs: 60_000,
      data: {
        a: sqlQuery("SELECT COUNT(*) AS n FROM c", [{ resource: `${U}/ViewDefinition/ftsof-shared-cohort`, label: "c" }]),
        b: sqlQuery("SELECT MIN(id) AS first_id FROM c", [{ resource: `${U}/ViewDefinition/ftsof-shared-cohort`, label: "c" }]),
        context: {
          resourceType: "ViewDefinition", url: `${U}/ViewDefinition/ftsof-shared-cohort`, status: "active", resource: "Patient",
          where: [{ path: "id.startsWith('ftsof-')" }],
          select: [{ column: [{ name: "id", path: "getResourceKey()", type: "id" }] }],
        },
      },
      test: async ctx => {
        const { a, b, context } = ctx.test.data;
        const { outputs } = await ctx.fns.exportRun([
          { name: "subject", part: [{ name: "name", valueString: "a" }, { name: "subjectResource", resource: a }] },
          { name: "subject", part: [{ name: "name", valueString: "b" }, { name: "subjectResource", resource: b }] },
          { name: "context", resource: context },
          { name: "_format", valueCode: "json" },
        ]);
        ctx.expect(outputs.map(o => ctx.fns.outputPart(o, "name", "valueString")).sort()).toEqual(["a", "b"]);
        ctx.expect(ctx.fns.json((await ctx.fns.download(ctx.fns.outputUrl(outputs, "a"))).text)).toEqual([{ n: 3 }]);
        ctx.expect(ctx.fns.json((await ctx.fns.download(ctx.fns.outputUrl(outputs, "b"))).text)).toEqual([{ first_id: "ftsof-p1" }]);
      },
    },

    // ---------------------------------------------------------------- cancellation
    "export-cancel": {
      title: "[exp-22] DELETE on the status URL is 202 Accepted; later polls are 404",
      features: ["op:sql-export"], fixtures: ["data"],
      test: async ctx => {
        const k = await ctx.server.fetch("$sql-export", { method: "POST", headers: { prefer: "respond-async" }, body: JSON.stringify(ctx.fns.P([ctx.fns.subject("x", VD)])) });
        ctx.match(k, { status: 202, headers: { "content-location": ctx.is.String } });
        const status = ctx.fns.string(k.headers.get("content-location"));
        const d = await ctx.server.fetch(status, { method: "DELETE" });
        // Operation Flow, step 6 and the Flow Status Codes table: cancellation accepted is 202
        ctx.expect(d.status, "DELETE on the status URL").toBe(202);
        ctx.match(await ctx.server.fetch(status, { redirect: "manual" }), { status: 404 });
      },
    },
  },
});
