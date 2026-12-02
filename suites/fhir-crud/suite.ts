// FHIR R4 RESTful API: create / read / vread / update / delete / history, errors, Prefer, transaction.
// One flat level of tests: id → { title, features?, deps?, after?, test(ctx) }. Everything comes in ctx:
//   ctx.server  — the server under test (exact interactions: create/read/…/request; calls are recorded)
//   ctx.match   — Aidbox Matcho-style partial match: ctx.match(r, { status: 200, body: { id: "present?" } })
//   ctx.expect  — bun's expect, for anything else
//   ctx.gen     — test data: ctx.gen.patient({ gender: "male" }) → a valid Patient, unique per run
//   ctx.deps.X  — what test or fixture X returned (X listed in deps runs first; if it did not pass → skip)
//   after: [X]  — run after X whatever its result (order only)
//   ctx.ok(r)   — body of a 2xx response, otherwise "error" (setup broke, not the checked behaviour)
import type { TestSuite } from "fhirtone";

const representation = { headers: { Prefer: "return=representation" } };

export default {
  title: "FHIR R4 RESTful API — create / read / update / delete / history",
  spec: { canonical: "http://hl7.org/fhir/R4/http.html", version: "4.0.1" },

  fixtures: {
    // An empty Patient table: for tests that count what is there.
    "empty-patients": { truncate: ["Patient"] },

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
      title: "[http-create] create returns 201 with id, Location and meta.versionId",
      features: ["interaction:Patient.create"],
      test: async ctx => {
        const r = await ctx.server.create(ctx.gen.patient(), representation);
        ctx.match(r, {
          status: 201,
          headers: { location: `#Patient/${r.body?.id}` },
          body: { resourceType: "Patient", id: "not-blank?", meta: { versionId: "present?", lastUpdated: "present?" } },
        });
        return r.body;                      // → ctx.deps.create in the tests below
      },
    },

    read: {
      title: "[http-read] read returns 200 and the same content",
      features: ["interaction:Patient.read"],
      deps: ["create"],
      test: async ctx => {
        const pt = ctx.deps.create;
        const r = await ctx.server.read("Patient", pt.id);
        ctx.match(r, {
          status: 200,
          headers: { etag: `#${pt.meta.versionId}` },
          body: { id: pt.id, name: [{ family: pt.name[0].family }], birthDate: pt.birthDate },
        });
      },
    },

    update: {
      title: "[http-update] update returns 200 and increments versionId",
      features: ["interaction:Patient.update"],
      deps: ["create"],
      test: async ctx => {
        const pt = ctx.deps.create;
        const r = await ctx.server.update(ctx.gen.patient({ id: pt.id, gender: "male" }), representation);
        ctx.expect(r.status).toBe(200);
        ctx.expect(r.body.gender).toBe("male");
        ctx.expect(r.body.meta.versionId).not.toBe(pt.meta.versionId);
        return r.body;
      },
    },

    vread: {
      title: "[http-vread] vread returns the first version",
      features: ["interaction:Patient.vread"],
      deps: ["create", "update"],
      test: async ctx => {
        const pt = ctx.deps.create;
        const r = await ctx.server.vread("Patient", pt.id, pt.meta.versionId);
        ctx.expect(r.status).toBe(200);
        ctx.expect(r.body.gender).toBe("female");
      },
    },

    "instance-history": {
      title: "[http-history] instance history lists both versions",
      features: ["interaction:Patient.history-instance"],
      deps: ["create", "update"],
      test: async ctx => {
        const r = await ctx.server.history("Patient", ctx.deps.create.id);
        ctx.match(r, { status: 200, body: { resourceType: "Bundle", type: "history", entry: { $length: 2 } } });
      },
    },

    "stale-if-match": {
      title: "[http-concurrency] update with a stale If-Match is 412",
      features: ["interaction:Patient.update"],
      deps: ["create", "update"],
      test: async ctx => {
        const pt = ctx.deps.create;
        const r = await ctx.server.update(ctx.gen.patient({ id: pt.id }), { headers: { "If-Match": `W/"${pt.meta.versionId}"` } });
        ctx.expect(r.status).toBe(412);
      },
    },

    delete: {
      title: "[http-delete] delete returns 200 or 204",
      features: ["interaction:Patient.delete"],
      deps: ["create"],
      after: ["vread", "instance-history", "stale-if-match"],   // they read it; their result does not matter here
      test: async ctx => {
        const r = await ctx.server.delete("Patient", ctx.deps.create.id);
        ctx.expect([200, 204]).toContain(r.status);
      },
    },

    "read-deleted": {
      title: "[http-delete] read after delete is 410 Gone",
      features: ["interaction:Patient.read"],
      deps: ["create", "delete"],
      test: async ctx => {
        const r = await ctx.server.read("Patient", ctx.deps.create.id);
        ctx.expect(r.status).toBe(410);
      },
    },

    "read-unknown": {
      title: "[http-read] read of an unknown id is 404 with OperationOutcome",
      features: ["interaction:Patient.read"],
      test: async ctx => {
        const r = await ctx.server.read("Patient", ctx.gen.uid("does-not-exist-"));
        ctx.match(r, { status: 404, body: { resourceType: "OperationOutcome" } });
      },
    },

    "create-wrong-type": {
      title: "[http-create] create with a wrong resourceType in body is 400",
      features: ["interaction:Patient.create"],
      test: async ctx => {
        // body says Observation, URL says Patient — so request(), not create() (which takes the type from the body)
        const r = await ctx.server.request("POST", "Patient", ctx.gen.observation());
        ctx.expect(r.status).toBe(400);
      },
    },

    "create-invalid": {
      title: "[http-create] create of an invalid resource is 400 or 422 with OperationOutcome",
      features: ["interaction:Patient.create"],
      test: async ctx => {
        const r = await ctx.server.create(ctx.gen.patient({ gender: "not-a-gender" }));
        ctx.match(r, { status: { $enum: [400, 422] }, body: { resourceType: "OperationOutcome" } });
      },
    },

    "unknown-type": {
      title: "unknown resource type is 404 or 400",
      test: async ctx => {
        const r = await ctx.server.read("NoSuchType", "1");
        ctx.expect([400, 404]).toContain(r.status);
      },
    },

    "prefer-minimal": {
      title: "[http-prefer] return=minimal gives an empty body",
      features: ["interaction:Patient.create"],
      test: async ctx => {
        const r = await ctx.server.create(ctx.gen.patient(), { headers: { Prefer: "return=minimal" } });
        ctx.expect(r.status).toBe(201);
        ctx.expect(r.text.trim()).toBe("");
      },
    },

    "prefer-outcome": {
      title: "[http-prefer] return=OperationOutcome gives an OperationOutcome",
      features: ["interaction:Patient.create"],
      test: async ctx => {
        const r = await ctx.server.create(ctx.gen.patient(), { headers: { Prefer: "return=OperationOutcome" } });
        ctx.expect(r.status).toBe(201);
        ctx.expect(r.body?.resourceType).toBe("OperationOutcome");
      },
    },

    transaction: {
      title: "[http-transaction] transaction Bundle resolves urn:uuid references",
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
      title: "[http-read] references are stored as written",
      features: ["interaction:Observation.read"],
      deps: ["chart"],
      test: async ctx => {
        const { pt, enc, hr } = ctx.deps.chart;
        const r = await ctx.server.read("Observation", hr.id);
        ctx.match(r, { status: 200, body: { subject: { reference: `Patient/${pt.id}` }, encounter: { reference: `Encounter/${enc.id}` } } });
      },
    },

    "type-history": {
      title: "[http-history] _history on a type lists exactly what was written",
      features: ["interaction:Patient.history-type"],
      deps: ["empty-patients"],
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
