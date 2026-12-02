// FHIR R4 RESTful API: create / read / vread / update / delete / history, errors, Prefer, transaction.
// A test is { title, features?, deps?, test(ctx) }. Everything comes in ctx:
//   ctx.server  — the server under test (exact interactions: create/read/…/request; calls are recorded)
//   ctx.expect  — bun's expect
//   ctx.deps.X  — what test or fixture X returned (X must be listed in deps; it runs first; if it did not pass → skip)
//   after: [X]  — run after X whatever its result (order only)
//   ctx.ok(r)   — body of a 2xx response, otherwise "error" (setup broke, not the checked behaviour)
import type { TestSuite } from "fhirtone";

const patient = (family: string) => ({ resourceType: "Patient", name: [{ family, given: ["Test"] }], gender: "female", birthDate: "1990-02-03" });
const representation = { headers: { Prefer: "return=representation" } };

export default {
  title: "FHIR R4 RESTful API — create / read / update / delete / history",
  spec: { canonical: "http://hl7.org/fhir/R4/http.html", version: "4.0.1" },

  fixtures: {
    // An empty Patient table: for tests that count what is there.
    "empty-patients": {
      setup: async ctx => { await ctx.server.truncate(["Patient"]); },
    },
  },

  tests: {
    lifecycle: {
      title: "Patient lifecycle",
      tests: {
        create: {
          title: "[http-create] create returns 201 with id, Location and meta.versionId",
          features: ["interaction:Patient.create"],
          test: async ctx => {
            const r = await ctx.server.create(patient("CrudLifecycle"), representation);
            ctx.expect(r.status).toBe(201);
            ctx.expect(r.body.resourceType).toBe("Patient");
            ctx.expect(typeof r.body.id).toBe("string");
            ctx.expect(r.headers.get("location")).toContain(`Patient/${r.body.id}`);
            ctx.expect(r.body.meta?.versionId).toBeTruthy();
            ctx.expect(r.body.meta?.lastUpdated).toBeTruthy();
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
            ctx.expect(r.status).toBe(200);
            ctx.expect(r.body.id).toBe(pt.id);
            ctx.expect(r.body.name[0].family).toBe("CrudLifecycle");
            ctx.expect(r.body.birthDate).toBe("1990-02-03");
            ctx.expect(r.headers.get("etag")).toContain(pt.meta.versionId);
          },
        },

        update: {
          title: "[http-update] update returns 200 and increments versionId",
          features: ["interaction:Patient.update"],
          deps: ["create"],
          test: async ctx => {
            const pt = ctx.deps.create;
            const r = await ctx.server.update({ ...patient("CrudUpdated"), id: pt.id }, representation);
            ctx.expect(r.status).toBe(200);
            ctx.expect(r.body.name[0].family).toBe("CrudUpdated");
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
            ctx.expect(r.body.name[0].family).toBe("CrudLifecycle");
          },
        },

        "instance-history": {
          title: "[http-history] instance history lists both versions",
          features: ["interaction:Patient.history-instance"],
          deps: ["create", "update"],
          test: async ctx => {
            const r = await ctx.server.history("Patient", ctx.deps.create.id);
            ctx.expect(r.status).toBe(200);
            ctx.expect(r.body.resourceType).toBe("Bundle");
            ctx.expect(r.body.type).toBe("history");
            ctx.expect(r.body.entry.length).toBe(2);
          },
        },

        "stale-if-match": {
          title: "[http-concurrency] update with a stale If-Match is 412",
          features: ["interaction:Patient.update"],
          deps: ["create", "update"],
          test: async ctx => {
            const pt = ctx.deps.create;
            const r = await ctx.server.update({ ...patient("CrudStale"), id: pt.id }, { headers: { "If-Match": `W/"${pt.meta.versionId}"` } });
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
      },
    },

    errors: {
      title: "errors",
      tests: {
        "read-unknown": {
          title: "[http-read] read of an unknown id is 404 with OperationOutcome",
          features: ["interaction:Patient.read"],
          test: async ctx => {
            const r = await ctx.server.read("Patient", "fhirtone-does-not-exist-42");
            ctx.expect(r.status).toBe(404);
            ctx.expect(r.body?.resourceType).toBe("OperationOutcome");
          },
        },

        "create-wrong-type": {
          title: "[http-create] create with a wrong resourceType in body is 400",
          features: ["interaction:Patient.create"],
          test: async ctx => {
            // body says Observation, URL says Patient — so request(), not create() (which takes the type from the body)
            const r = await ctx.server.request("POST", "Patient", { resourceType: "Observation", status: "final", code: { text: "x" } });
            ctx.expect(r.status).toBe(400);
          },
        },

        "create-invalid": {
          title: "[http-create] create of an invalid resource is 400 or 422 with OperationOutcome",
          features: ["interaction:Patient.create"],
          test: async ctx => {
            const r = await ctx.server.create({ resourceType: "Patient", gender: "not-a-gender" });
            ctx.expect([400, 422]).toContain(r.status);
            ctx.expect(r.body?.resourceType).toBe("OperationOutcome");
          },
        },

        "unknown-type": {
          title: "unknown resource type is 404 or 400",
          test: async ctx => {
            const r = await ctx.server.read("NoSuchType", "1");
            ctx.expect([400, 404]).toContain(r.status);
          },
        },
      },
    },

    prefer: {
      title: "Prefer header",
      features: ["interaction:Patient.create"],
      tests: {
        "prefer-minimal": {
          title: "[http-prefer] return=minimal gives an empty body",
          test: async ctx => {
            const r = await ctx.server.create(patient("CrudMinimal"), { headers: { Prefer: "return=minimal" } });
            ctx.expect(r.status).toBe(201);
            ctx.expect(r.text.trim()).toBe("");
          },
        },

        "prefer-outcome": {
          title: "[http-prefer] return=OperationOutcome gives an OperationOutcome",
          test: async ctx => {
            const r = await ctx.server.create(patient("CrudOO"), { headers: { Prefer: "return=OperationOutcome" } });
            ctx.expect(r.status).toBe(201);
            ctx.expect(r.body?.resourceType).toBe("OperationOutcome");
          },
        },
      },
    },

    transaction: {
      title: "[http-transaction] transaction Bundle resolves urn:uuid references",
      features: ["interaction:transaction"],
      test: async ctx => {
        const pt = "urn:uuid:11111111-1111-1111-1111-111111111111";
        const r = await ctx.server.transaction({
          resourceType: "Bundle", type: "transaction",
          entry: [
            { fullUrl: pt, resource: patient("CrudTx"), request: { method: "POST", url: "Patient" } },
            { resource: { resourceType: "Observation", status: "final", code: { text: "hr" }, subject: { reference: pt } }, request: { method: "POST", url: "Observation" } },
          ],
        });
        ctx.expect(r.status).toBe(200);
        ctx.expect(r.body.type).toBe("transaction-response");
        const ref = (loc: string) => loc.replace(/^.*?\/?([A-Z][A-Za-z]+\/[^/]+)(\/_history.*)?$/, "$1"); // "Patient/123"
        const [obsType, obsId] = ref(r.body.entry[1].response.location).split("/");
        const obs = ctx.ok(await ctx.server.read(obsType, obsId));
        ctx.expect(obs.subject.reference).toBe(ref(r.body.entry[0].response.location));
      },
    },

    "type-history": {
      title: "[http-history] _history on a type lists exactly what was written",
      features: ["interaction:Patient.history-type"],
      deps: ["empty-patients"],
      test: async ctx => {
        ctx.ok(await ctx.server.create(patient("HistA")));
        ctx.ok(await ctx.server.create(patient("HistB")));
        const r = await ctx.server.history("Patient");
        ctx.expect(r.status).toBe(200);
        ctx.expect(r.body.type).toBe("history");
        ctx.expect(r.body.entry.length).toBe(2);
      },
    },
  },
} satisfies TestSuite;
