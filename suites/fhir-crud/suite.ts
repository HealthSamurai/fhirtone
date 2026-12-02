// FHIR R4 RESTful API: create / read / vread / update / delete / history, errors, Prefer, transaction.
// Spec: https://hl7.org/fhir/R4/http.html — "[3.1.0.8]" in a title is the section number on that page.
// One flat level of tests: id → { title, features?, deps?, after?, test(ctx) }. Everything comes in ctx:
//   ctx.server  — the server under test (exact interactions: create/read/…/request; calls are recorded)
//   ctx.match   — Aidbox Matcho-style partial match: ctx.match(r, { status: 200, body: { id: "present?" } })
//   ctx.expect  — bun's expect, for anything else
//   ctx.gen     — test data: ctx.gen.patient({ gender: "male" }) → a valid Patient, unique per run
//   fixtures: ["patient"] → ctx.fixtures.patient — data prepared once per server (fixtures below).
//                           Tests never pass data to each other; a broken fixture makes its tests "error".
//   ctx.ok(r)   — body of a 2xx response, otherwise "error" (setup broke, not the checked behaviour)
import { cases, type TestSuite } from "fhirtone";

const representation = { headers: { Prefer: "return=representation" } };

export default {
  title: "FHIR R4 RESTful API — create / read / update / delete / history",
  spec: { canonical: "http://hl7.org/fhir/R4/http.html", version: "4.0.1" },

  fixtures: {
    // An empty Patient table: for tests that count what is there.
    "empty-patients": { truncate: ["Patient"] },

    // One patient, as created by the server: ctx.fixtures.patient.pt
    patient: {
      resources: { pt: { resourceType: "Patient", name: [{ family: "CrudRead", given: ["Test"] }], gender: "female", birthDate: "1990-02-03" } },
    },

    // A patient with two versions: ctx.fixtures.versioned.v1 / .v2
    versioned: {
      resources: { v1: { resourceType: "Patient", name: [{ family: "CrudVersioned" }], gender: "female" } },
      setup: async ctx => {
        const v1 = ctx.resources.v1;
        const v2 = ctx.ok(await ctx.server.update({ ...v1, gender: "male" }, representation));
        return { v1, v2 };
      },
    },

    // A patient that was deleted: ctx.fixtures.deleted.pt
    deleted: {
      resources: { pt: { resourceType: "Patient", name: [{ family: "CrudDeleted" }] } },
      setup: async ctx => { ctx.ok(await ctx.server.delete("Patient", ctx.resources.pt.id!)); },
    },

    // Resources as data: created in this order; "@pt" becomes "Patient/<id the server gave>".
    chart: {
      resources: {
        pt:  { resourceType: "Patient", name: [{ family: "Chart", given: ["Test"] }], gender: "male" },
        enc: { resourceType: "Encounter", status: "finished", class: { system: "http://terminology.hl7.org/CodeSystem/v3-ActCode", code: "AMB" }, subject: { reference: "@pt" } },
        hr:  { resourceType: "Observation", status: "final", code: { text: "heart rate" }, subject: { reference: "@pt" }, encounter: { reference: "@enc" } },
      },
    },
  },

  tests: {
    create: {
      title: "[3.1.0.8] create returns 201 with id, Location and meta.versionId",
      features: ["interaction:Patient.create"],
      test: async ctx => {
        const r = await ctx.server.create(ctx.gen.patient(), representation);
        ctx.match(r, {
          status: 201,
          headers: { location: `#Patient/${r.body?.id}` },
          body: { resourceType: "Patient", id: ctx.is.Id, meta: { versionId: ctx.is.Id, lastUpdated: ctx.is.Instant } },
        });
      },
    },

    read: {
      title: "[3.1.0.2] read returns 200 and the same content",
      features: ["interaction:Patient.read"],
      readOnly: true,
      fixtures: ["patient"],
      test: async ctx => {
        const { pt } = ctx.fixtures.patient;
        const r = await ctx.server.read("Patient", pt.id);
        ctx.match(r, {
          status: 200,
          headers: { etag: `#${pt.meta.versionId}` },
          body: { id: pt.id, name: [{ family: "CrudRead" }], birthDate: "1990-02-03" },
        });
      },
    },

    update: {
      title: "[3.1.0.4] [3.1.0.1.3] update returns 200 and increments versionId",
      features: ["interaction:Patient.update"],
      test: async ctx => {
        const pt = ctx.ok(await ctx.server.create(ctx.gen.patient(), representation));
        const r = await ctx.server.update({ ...pt, gender: "male" }, representation);
        ctx.match(r, { status: 200, body: { gender: "male", meta: { versionId: (v: string) => v !== pt.meta.versionId } } });
      },
    },

    vread: {
      title: "[3.1.0.3] vread returns the first version",
      features: ["interaction:Patient.vread"],
      readOnly: true,
      fixtures: ["versioned"],
      test: async ctx => {
        const { v1 } = ctx.fixtures.versioned;
        const r = await ctx.server.vread("Patient", v1.id, v1.meta.versionId);
        ctx.match(r, { status: 200, body: { gender: "female", meta: { versionId: v1.meta.versionId } } });
      },
    },

    "instance-history": {
      title: "[3.1.0.12] instance history lists both versions",
      features: ["interaction:Patient.history-instance"],
      readOnly: true,
      fixtures: ["versioned"],
      test: async ctx => {
        const r = await ctx.server.history("Patient", ctx.fixtures.versioned.v1.id);
        ctx.match(r, { status: 200, body: { resourceType: "Bundle", type: "history", entry: { $length: 2 } } });
      },
    },

    "stale-if-match": {
      title: "[3.1.0.5] update with a stale If-Match is 412",
      features: ["interaction:Patient.update", "caps:Patient.versioning=versioned-update"],
      fixtures: ["versioned"],
      test: async ctx => {
        const { v1 } = ctx.fixtures.versioned;
        const r = await ctx.server.update({ ...v1, gender: "other" }, { headers: { "If-Match": `W/"${v1.meta.versionId}"` } });
        ctx.match(r, { status: 412 });
      },
    },

    delete: {
      title: "[3.1.0.7] delete returns 200 or 204",
      features: ["interaction:Patient.delete"],
      test: async ctx => {
        const pt = ctx.ok(await ctx.server.create(ctx.gen.patient(), representation));
        const r = await ctx.server.delete("Patient", pt.id);
        ctx.match(r, { status: { $enum: [200, 204] } });
      },
    },

    "read-deleted": {
      title: "[3.1.0.2] [3.1.0.7] read after delete is 410 Gone",
      features: ["interaction:Patient.read", "interaction:Patient.delete"],
      readOnly: true,
      fixtures: ["deleted"],
      test: async ctx => {
        const r = await ctx.server.read("Patient", ctx.fixtures.deleted.pt.id);
        ctx.match(r, { status: 410 });
      },
    },

    // one test per row: ids read-unknown.patient, read-unknown.observation
    ...cases("read-unknown", [{ id: "patient", type: "Patient" }, { id: "observation", type: "Observation" }], {
      title: r => `[3.1.0.2] [3.1.0.1.5] read of an unknown ${r.type} id is 404 with OperationOutcome`,
      features: r => [`interaction:${r.type}.read`],
      readOnly: true,
      test: r => async ctx => {
        const res = await ctx.server.read(r.type, ctx.gen.uid("does-not-exist-"));
        ctx.match(res, { status: 404, body: { resourceType: "OperationOutcome" } });
      },
    }),

    "create-wrong-type": {
      title: "[3.1.0.8] create with a wrong resourceType in body is 400",
      features: ["interaction:Patient.create"],
      test: async ctx => {
        // body says Observation, URL says Patient — so request(), not create() (which takes the type from the body)
        const r = await ctx.server.request("POST", "Patient", ctx.gen.observation());
        ctx.expect(r.status).toBe(400);
      },
    },

    "create-invalid": {
      title: "[3.1.0.8] create of an invalid resource is 400 or 422 with OperationOutcome",
      features: ["interaction:Patient.create"],
      test: async ctx => {
        const r = await ctx.server.create(ctx.gen.patient({ gender: "not-a-gender" }));
        ctx.match(r, { status: { $enum: [400, 422] }, body: { resourceType: "OperationOutcome" } });
      },
    },

    "unknown-type": {
      title: "[3.1.0.17] unknown resource type is 404 or 400",
      test: async ctx => {
        const r = await ctx.server.read("NoSuchType", "1");
        ctx.expect([400, 404]).toContain(r.status);
      },
    },

    "prefer-minimal": {
      title: "[3.1.0.1.8] return=minimal gives an empty body",
      features: ["interaction:Patient.create"],
      test: async ctx => {
        const r = await ctx.server.create(ctx.gen.patient(), { headers: { Prefer: "return=minimal" } });
        ctx.expect(r.status).toBe(201);
        ctx.expect(r.text.trim()).toBe("");
      },
    },

    "prefer-outcome": {
      title: "[3.1.0.1.8] return=OperationOutcome gives an OperationOutcome",
      features: ["interaction:Patient.create"],
      test: async ctx => {
        const r = await ctx.server.create(ctx.gen.patient(), { headers: { Prefer: "return=OperationOutcome" } });
        ctx.expect(r.status).toBe(201);
        ctx.expect(r.body?.resourceType).toBe("OperationOutcome");
      },
    },

    transaction: {
      title: "[3.1.0.11.2] transaction Bundle resolves urn:uuid references",
      features: ["interaction:transaction"],
      test: async ctx => {
        const pt = ctx.gen.patient();
        const bundle: any = ctx.gen.transaction([pt]);
        const ptUrl = bundle.entry[0].fullUrl;
        bundle.entry.push({ resource: ctx.gen.observation({ subject: ptUrl }), request: { method: "POST", url: "Observation" } });
        const r = await ctx.server.transaction(bundle);
        ctx.expect(r.status).toBe(200);
        ctx.expect(r.body.type).toBe("transaction-response");
        const ref = (loc: string) => loc.replace(/^.*?\/?([A-Z][A-Za-z]+\/[^/]+)(\/_history.*)?$/, "$1"); // "Patient/123"
        const [obsType, obsId] = ref(r.body.entry[1].response.location).split("/");
        const obs = ctx.ok(await ctx.server.read(obsType, obsId));
        ctx.expect(obs.subject.reference).toBe(ref(r.body.entry[0].response.location));
      },
    },

    "read-references": {
      title: "[3.1.0.2] references are stored as written",
      features: ["interaction:Observation.read"],
      fixtures: ["chart"],
      test: async ctx => {
        const { pt, enc, hr } = ctx.fixtures.chart;
        const r = await ctx.server.read("Observation", hr.id);
        ctx.match(r, { status: 200, body: { subject: { reference: `Patient/${pt.id}` }, encounter: { reference: `Encounter/${enc.id}` } } });
      },
    },

    "type-history": {
      title: "[3.1.0.12] _history on a type lists exactly what was written",
      features: ["interaction:Patient.history-type"],
      fixtures: ["empty-patients"],
      test: async ctx => {
        ctx.ok(await ctx.server.create(ctx.gen.patient()));
        ctx.ok(await ctx.server.create(ctx.gen.patient()));
        const r = await ctx.server.history("Patient");
        ctx.expect(r.status).toBe(200);
        ctx.expect(r.body.type).toBe("history");
        ctx.expect(r.body.entry.length).toBe(2);
      },
    },
  },
} satisfies TestSuite;
