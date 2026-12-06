// SQL on FHIR v2 — $sql-export (OperationDefinition-SQLExport.html): the asynchronous job — kick-off, polling,
// manifest, downloads — its formats, filters, rejected requests and cancellation.
//
// Data: data/sof.ndjson — patients, observations, groups, ViewDefinitions and SQLQuery Libraries, all ids "ftsof-",
// so the views only see our rows even on a server full of other data.
import { defineCase } from "fhirtone";
import { ids, ndjson, string } from "../json";
import { VD, P, subject, outputPart, exportJob } from "../lib";

export default defineCase({
  title: "$sql-export",
  spec: "OperationDefinition-SQLExport.html",

  fixtures: {
    data: { title: "ftsof-* patients, observations, groups, views, libraries", import: ["data/sof.ndjson"] },
  },

  tests: {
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
  },
});
