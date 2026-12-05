// FHIR R4 RESTful API: create / read / vread / update / delete / history, errors, Prefer, transaction.
// Spec: https://hl7.org/fhir/R4/http.html — "[3.1.0.8]" in a title is the section number on that page.
// One flat level of tests: id → { title, features?, deps?, after?, test(ctx) }. Everything comes in ctx:
//   ctx.server  — the server under test (exact interactions: create/read/…/request; calls are recorded)
//   ctx.match   — Aidbox Matcho-style partial match: ctx.match(r, { status: 200, body: { id: "present?" } })
//   ctx.expect  — bun's expect, for anything else
//   ctx.gen     — test data: ctx.gen.patient({ gender: "male" }) → a valid Patient, unique per run
//   fixtures: ["patient"] → ctx.fixtures.patient — data prepared once per server (fixtures below).
//                           Tests never pass data to each other; a broken fixture makes its tests "error".
//   ctx.ok(r)   — non-null body of a 2xx response, otherwise "error" (setup broke, not the checked behaviour)
import { defineCase } from "fhirtone";

const representation = { headers: { Prefer: "return=representation" } };

export default defineCase({
  title: "CRUD: create, read, update, delete, history",

  fixtures: {
    // The chart fixture may still be live. Delete its dependents before their targets.
    "empty-patients": { truncate: ["Observation", "Encounter", "Patient"] },

    // One patient, as created by the server: ctx.fixtures.patient.pt
    patient: {
      resources: { pt: { resourceType: "Patient", name: [{ family: "CrudRead", given: ["Test"] }], gender: "female", birthDate: "1990-02-03" } },
    },

    // A patient with two versions: ctx.fixtures.versioned.v1 / .v2
    versioned: {
      resources: { v1: { resourceType: "Patient", name: [{ family: "CrudVersioned" }], gender: "female" } },
      setup: async ctx => {
        const v1 = ctx.resources.v1;
        const versionId = v1.meta?.versionId;
        if (!versionId) throw new Error("Expected meta.versionId on the first Patient version");
        const v2 = ctx.ok(await ctx.server.update({ ...v1, gender: "male" }, representation));
        return { v1, v2, versionId };
      },
    },

    // A patient that was deleted: ctx.fixtures.deleted.pt
    deleted: {
      resources: { pt: { resourceType: "Patient", name: [{ family: "CrudDeleted" }] } },
      setup: async ctx => {
        const r = await ctx.server.delete("Patient", ctx.resources.pt.id);
        ctx.match(r, { status: (s: number) => s >= 200 && s < 300 });
      },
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
      spec: "http.html#read",
      features: ["interaction:Patient.read"],
      readOnly: true,
      fixtures: ["patient"],
      test: async ctx => {
        const { pt } = ctx.fixtures.patient;
        const versionId = pt.meta?.versionId;
        if (!versionId) throw new Error("Expected meta.versionId on the fixture Patient");
        const r = await ctx.server.read("Patient", pt.id);
        ctx.match(r, {
          status: 200,
          headers: { etag: `#${versionId}` },
          body: { id: pt.id, name: [{ family: "CrudRead" }], birthDate: "1990-02-03" },
        });
      },
    },

    update: {
      title: "[3.1.0.4] [3.1.0.1.3] update returns 200 and increments versionId",
      features: ["interaction:Patient.update"],
      test: async ctx => {
        const pt = ctx.ok(await ctx.server.create(ctx.gen.patient(), representation));
        const oldVersion = pt.meta?.versionId;
        if (!pt.id || !oldVersion) throw new Error("Expected id and meta.versionId on the created Patient");
        const r = await ctx.server.update({ ...pt, id: pt.id, gender: "male" }, representation);
        ctx.match(r, { status: 200, body: { gender: "male", meta: { versionId: (v: unknown) => typeof v === "string" && v !== oldVersion } } });
      },
    },

    vread: {
      title: "[3.1.0.3] vread returns the first version",
      features: ["interaction:Patient.vread"],
      readOnly: true,
      fixtures: ["versioned"],
      test: async ctx => {
        const { v1, versionId } = ctx.fixtures.versioned;
        const r = await ctx.server.vread("Patient", v1.id, versionId);
        ctx.match(r, { status: 200, body: { gender: "female", meta: { versionId } } });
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
        const { v1, versionId } = ctx.fixtures.versioned;
        const r = await ctx.server.update({ ...v1, gender: "other" }, { headers: { "If-Match": `W/"${versionId}"` } });
        ctx.match(r, { status: 412 });
      },
    },

    delete: {
      title: "[3.1.0.7] delete returns 200 or 204",
      features: ["interaction:Patient.delete"],
      test: async ctx => {
        const pt = ctx.ok(await ctx.server.create(ctx.gen.patient(), representation));
        if (!pt.id) throw new Error("Expected an id on the created Patient");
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

    "read-unknown.patient": {
      title: "[3.1.0.2] [3.1.0.1.5] read of an unknown Patient id is 404 with OperationOutcome",
      features: ["interaction:Patient.read"],
      readOnly: true,
      test: async ctx => {
        const res = await ctx.server.read("Patient", ctx.gen.uid("does-not-exist-"));
        ctx.match(res, { status: 404, body: { resourceType: "OperationOutcome" } });
      },
    },
    "read-unknown.observation": {
      title: "[3.1.0.2] [3.1.0.1.5] read of an unknown Observation id is 404 with OperationOutcome",
      features: ["interaction:Observation.read"],
      readOnly: true,
      test: async ctx => {
        const res = await ctx.server.read("Observation", ctx.gen.uid("does-not-exist-"));
        ctx.match(res, { status: 404, body: { resourceType: "OperationOutcome" } });
      },
    },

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
        const bundle = ctx.gen.transaction([pt]);
        const obsEntry = {
          resource: ctx.gen.observation({ subject: bundle.entry[0].fullUrl }),
          request: { method: "POST", url: "Observation" },
        };
        const r = await ctx.server.transaction({ ...bundle, entry: [...bundle.entry, obsEntry] });
        ctx.match(r, { status: 200, body: { type: "transaction-response" } });
        const patientLocation = r.body?.entry?.[0]?.response?.location;
        const obsLocation = r.body?.entry?.[1]?.response?.location;
        if (typeof patientLocation !== "string" || typeof obsLocation !== "string") {
          throw new Error("Expected locations for the Patient and Observation in the transaction response");
        }
        const ref = (loc: string) => loc.replace(/^.*?\/?([A-Z][A-Za-z]+\/[^/]+)(\/_history.*)?$/, "$1"); // "Patient/123"
        const [obsType, obsId] = ref(obsLocation).split("/");
        const obs = ctx.ok(await ctx.server.read(obsType, obsId));
        ctx.match(obs, { subject: { reference: ref(patientLocation) } });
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
        for (let i = 0; i < 2; i++) {
          const created = await ctx.server.create(ctx.gen.patient());
          ctx.match(created, { status: (s: number) => s >= 200 && s < 300 });
        }
        const r = await ctx.server.history("Patient");
        ctx.match(r, { status: 200, body: { type: "history", entry: { $length: 2 } } });
      },
    },
  },
});
