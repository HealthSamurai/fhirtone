// FHIR R4 RESTful API (http.html): create, read, vread, update, delete, history, errors, Prefer.
// Each test is written out as it goes over the wire — ctx.fns.get / post / put / delete with the path, headers and
// body inline (suite.ts) — and checks each answer with one ctx.match on { status, headers, body }.
// Tests follow the chapters of http.html; "[3.1.0.8]" in a title is the section number on that page.
// Fixtures are made once per server; a broken fixture makes its tests "error", not "fail".
import { suite } from "../suite";

export default suite.defineCase({
  title: "CRUD: create, read, update, delete, history",
  spec: "http.html",
  quote:
    "FHIR is described as a 'RESTful' specification based on common industry level use of the term REST.",

  fixtures: {
    // The chart fixture may still be live. Delete its dependents before their targets.
    "empty-patients": { truncate: ["Observation", "Encounter", "Patient"] },

    // One patient, as created by the server: ctx.fixtures.patient.pt
    patient: {
      resources: {
        pt: {
          resourceType: "Patient",
          name: [{ family: "CrudRead", given: ["Test"] }],
          gender: "female",
          birthDate: "1990-02-03",
        },
      },
    },

    // A patient with two versions: ctx.fixtures.versioned.v1 / .v2, versionId of v1
    versioned: {
      resources: {
        v1: { resourceType: "Patient", name: [{ family: "CrudVersioned" }], gender: "female" },
      },
      setup: async ctx => {
        const v1 = ctx.resources.v1;
        const versionId = v1.meta?.versionId;
        if (!versionId) throw new Error("Expected meta.versionId on the first Patient version");
        const v2 = ctx.ok(
          await ctx.fns.put({
            path: `Patient/${v1.id}`,
            headers: { Prefer: "return=representation" },
            body: { ...v1, gender: "male" },
          }),
        );
        return { v1, v2, versionId };
      },
    },

    // A patient that was deleted: ctx.fixtures.deleted.pt
    deleted: {
      resources: { pt: { resourceType: "Patient", name: [{ family: "CrudDeleted" }] } },
      setup: async ctx => {
        await ctx.fns.matchDelete(
          { path: `Patient/${ctx.resources.pt.id}` },
          {
            status: (s: number) => s >= 200 && s < 300,
          },
        );
      },
    },

    // Resources as data: created in this order; "@pt" becomes "Patient/<id the server gave>".
    chart: {
      resources: {
        pt: {
          resourceType: "Patient",
          name: [{ family: "Chart", given: ["Test"] }],
          gender: "male",
        },
        enc: {
          resourceType: "Encounter",
          status: "finished",
          class: { system: "http://terminology.hl7.org/CodeSystem/v3-ActCode", code: "AMB" },
          subject: { reference: "@pt" },
        },
        hr: {
          resourceType: "Observation",
          status: "final",
          code: { text: "heart rate" },
          subject: { reference: "@pt" },
          encounter: { reference: "@enc" },
        },
      },
    },
  },

  tests: {
    // ---------------------------------------------------------------- 3.1.0.1.5 HTTP Status Codes
    "unknown-type": {
      title: "[3.1.0.17] unknown resource type is 404 or 400",
      spec: "http.html#Status-Codes",
      quote: [
        "400 Bad Request - resource could not be parsed or failed basic FHIR validation rules",
        "404 Not Found - resource type not supported, or not a FHIR end-point",
      ],
      test: async ctx => {
        await ctx.fns.matchGet({ path: "NoSuchType/1" }, { status: { $enum: [400, 404] } });
      },
    },

    // ---------------------------------------------------------------- 3.1.0.1.8 Managing Return Content
    "prefer-minimal": {
      title: "[3.1.0.1.8] return=minimal gives an empty body",
      spec: "http.html#prefer",
      quote: "The first of these asks to return no body.",
      features: ["interaction:Patient.create"],
      test: async ctx => {
        await ctx.fns.matchPost(
          {
            path: "Patient",
            headers: { Prefer: "return=minimal" },
            body: {
              resourceType: "Patient",
              name: [{ family: "CrudMinimal", given: ["Test"] }],
              gender: "female",
              birthDate: "1990-02-03",
            },
          },
          {
            status: 201,
            text: ctx.is.EmptyString,
          },
        );
      },
    },

    "prefer-outcome": {
      title: "[3.1.0.1.8] return=OperationOutcome gives an OperationOutcome",
      spec: "http.html#prefer",
      quote:
        "the server to return an OperationOutcome resource containing hints and warnings about the operation rather than the full resource.",
      features: ["interaction:Patient.create"],
      test: async ctx => {
        await ctx.fns.matchPost(
          {
            path: "Patient",
            headers: { Prefer: "return=OperationOutcome" },
            body: {
              resourceType: "Patient",
              name: [{ family: "CrudOutcome", given: ["Test"] }],
              gender: "female",
              birthDate: "1990-02-03",
            },
          },
          {
            status: 201,
            body: { resourceType: "OperationOutcome" },
          },
        );
      },
    },

    // ---------------------------------------------------------------- 3.1.0.2 read
    read: {
      title: "[3.1.0.2] read returns 200 and the same content",
      spec: "http.html#read",
      quote: [
        "The returned resource SHALL have an id element with a value that is the [id].",
        "Servers SHOULD return an ETag header with the versionId of the resource (if versioning is supported) and a Last-Modified header.",
      ],
      features: ["interaction:Patient.read"],
      readOnly: true,
      fixtures: ["patient"],
      test: async ctx => {
        const { pt } = ctx.fixtures.patient;
        const versionId = pt.meta?.versionId;
        if (!versionId) throw new Error("Expected meta.versionId on the fixture Patient");
        await ctx.fns.matchGet(
          { path: `Patient/${pt.id}` },
          {
            status: 200,
            headers: { etag: `#${versionId}` },
            body: { id: pt.id, name: [{ family: "CrudRead" }], birthDate: "1990-02-03" },
          },
        );
      },
    },

    "read-references": {
      title: "[3.1.0.2] references are stored as written",
      spec: "http.html#read",
      quote: "The read interaction accesses the current contents of a resource.",
      features: ["interaction:Observation.read"],
      fixtures: ["chart"],
      test: async ctx => {
        const { pt, enc, hr } = ctx.fixtures.chart;
        await ctx.fns.matchGet(
          { path: `Observation/${hr.id}` },
          {
            status: 200,
            body: {
              subject: { reference: `Patient/${pt.id}` },
              encounter: { reference: `Encounter/${enc.id}` },
            },
          },
        );
      },
    },

    "read-deleted": {
      title: "[3.1.0.2] [3.1.0.7] read after delete is 410 Gone",
      spec: "http.html#read",
      quote:
        "Unknown resources and deleted resources are treated differently on a read: a GET for a deleted resource returns a 410 status code, whereas a GET for an unknown resource returns 404.",
      features: ["interaction:Patient.read", "interaction:Patient.delete"],
      readOnly: true,
      fixtures: ["deleted"],
      test: async ctx => {
        await ctx.fns.matchGet({ path: `Patient/${ctx.fixtures.deleted.pt.id}` }, { status: 410 });
      },
    },

    "read-unknown.patient": {
      title: "[3.1.0.2] [3.1.0.1.5] read of an unknown Patient id is 404 with OperationOutcome",
      spec: "http.html#read",
      quote: [
        "Unknown resources and deleted resources are treated differently on a read: a GET for a deleted resource returns a 410 status code, whereas a GET for an unknown resource returns 404.",
        {
          text: "In case of failure, servers SHOULD always return a body that contains an OperationOutcome resource.",
          spec: "http.html#Status-Codes",
        },
      ],
      features: ["interaction:Patient.read"],
      readOnly: true,
      test: async ctx => {
        await ctx.fns.matchGet(
          { path: `Patient/does-not-exist-${crypto.randomUUID()}` },
          {
            status: 404,
            body: { resourceType: "OperationOutcome" },
          },
        );
      },
    },

    "read-unknown.observation": {
      title: "[3.1.0.2] [3.1.0.1.5] read of an unknown Observation id is 404 with OperationOutcome",
      spec: "http.html#read",
      quote: [
        "Unknown resources and deleted resources are treated differently on a read: a GET for a deleted resource returns a 410 status code, whereas a GET for an unknown resource returns 404.",
        {
          text: "In case of failure, servers SHOULD always return a body that contains an OperationOutcome resource.",
          spec: "http.html#Status-Codes",
        },
      ],
      features: ["interaction:Observation.read"],
      readOnly: true,
      test: async ctx => {
        await ctx.fns.matchGet(
          { path: `Observation/does-not-exist-${crypto.randomUUID()}` },
          {
            status: 404,
            body: { resourceType: "OperationOutcome" },
          },
        );
      },
    },

    // ---------------------------------------------------------------- 3.1.0.3 vread
    vread: {
      title: "[3.1.0.3] vread returns the first version",
      spec: "http.html#vread",
      quote: "The vread interaction performs a version specific read of the resource.",
      features: ["interaction:Patient.vread"],
      readOnly: true,
      fixtures: ["versioned"],
      test: async ctx => {
        const { v1, versionId } = ctx.fixtures.versioned;
        await ctx.fns.matchGet(
          { path: `Patient/${v1.id}/_history/${versionId}` },
          {
            status: 200,
            body: { gender: "female", meta: { versionId } },
          },
        );
      },
    },

    // ---------------------------------------------------------------- 3.1.0.4 update
    update: {
      title: "[3.1.0.4] [3.1.0.1.3] update returns 200 and increments versionId",
      spec: "http.html#update",
      quote: [
        "the server SHALL return either a 200 OK HTTP status code if the resource was updated, or a 201 Created status code if the resource was created (or brought back to life/re-created), with a Last-Modified header, and an ETag header which contains the new versionId of the resource.",
        {
          text: "Each resource has an associated set of resource metadata elements.",
          spec: "http.html#versioning",
        },
      ],
      features: ["interaction:Patient.update"],
      test: async ctx => {
        const pt = ctx.ok(
          await ctx.fns.post({
            path: "Patient",
            headers: { Prefer: "return=representation" },
            body: {
              resourceType: "Patient",
              name: [{ family: "CrudUpdate", given: ["Test"] }],
              gender: "female",
              birthDate: "1990-02-03",
            },
          }),
        );
        const oldVersion = pt.meta?.versionId;
        if (!pt.id || !oldVersion)
          throw new Error("Expected id and meta.versionId on the created Patient");
        await ctx.fns.matchPut(
          {
            path: `Patient/${pt.id}`,
            headers: { Prefer: "return=representation" },
            body: {
              resourceType: "Patient",
              id: pt.id,
              name: [{ family: "CrudUpdate", given: ["Test"] }],
              gender: "male",
              birthDate: "1990-02-03",
            },
          },
          {
            status: 200,
            body: {
              gender: "male",
              meta: { versionId: (v: unknown) => typeof v === "string" && v !== oldVersion },
            },
          },
        );
      },
    },

    // ---------------------------------------------------------------- 3.1.0.5 Managing Resource Contention
    "stale-if-match": {
      title: "[3.1.0.5] update with a stale If-Match is 412",
      spec: "http.html#concurrency",
      quote:
        "If the version id given in the If-Match header does not match, the server returns a 412 Precondition Failed status code instead of updating the resource.",
      features: ["interaction:Patient.update", "caps:Patient.versioning=versioned-update"],
      fixtures: ["versioned"],
      test: async ctx => {
        const { v1, versionId } = ctx.fixtures.versioned;
        await ctx.fns.matchPut(
          {
            path: `Patient/${v1.id}`,
            headers: { "If-Match": `W/"${versionId}"` },
            body: { ...v1, gender: "other" },
          },
          { status: 412 },
        );
      },
    },

    // ---------------------------------------------------------------- 3.1.0.7 delete
    delete: {
      title: "[3.1.0.7] delete returns 200 or 204",
      spec: "http.html#delete",
      quote:
        "Upon successful deletion, or if the resource does not exist at all, the server should return either a 200 OK if the response contains a payload, or a 204 No Content with no response payload, or a 202 Accepted if the server wishes to be non-commital about the outcome of the delete.",
      features: ["interaction:Patient.delete"],
      test: async ctx => {
        const pt = ctx.ok(
          await ctx.fns.post({
            path: "Patient",
            headers: { Prefer: "return=representation" },
            body: {
              resourceType: "Patient",
              name: [{ family: "CrudDelete", given: ["Test"] }],
              gender: "female",
              birthDate: "1990-02-03",
            },
          }),
        );
        if (!pt.id) throw new Error("Expected an id on the created Patient");
        await ctx.fns.matchDelete({ path: `Patient/${pt.id}` }, { status: { $enum: [200, 204] } });
      },
    },

    // ---------------------------------------------------------------- 3.1.0.8 create
    create: {
      title: "[3.1.0.8] create returns 201 with id, Location and meta.versionId",
      spec: "http.html#create",
      quote: [
        "The server returns a 201 Created HTTP status code, and SHALL also return a Location header which contains the new Logical Id and Version Id of the created resource version",
        "The server SHALL populate the id, meta.versionId and meta.lastUpdated with the new correct values.",
      ],
      features: ["interaction:Patient.create"],
      test: async ctx => {
        const r = await ctx.fns.post({
          path: "Patient",
          headers: { Prefer: "return=representation" },
          body: {
            resourceType: "Patient",
            name: [{ family: "CrudCreate", given: ["Test"] }],
            gender: "female",
            birthDate: "1990-02-03",
          },
        });
        ctx.match(r, {
          status: 201,
          headers: { location: `#Patient/${r.body?.id}` },
          body: {
            resourceType: "Patient",
            id: ctx.is.Id,
            meta: { versionId: ctx.is.Id, lastUpdated: ctx.is.Instant },
          },
        });
      },
    },

    "create-wrong-type": {
      title: "[3.1.0.8] create with a wrong resourceType in body is 400",
      spec: "http.html#create",
      quote: "The request body SHALL be a FHIR Resource.",
      features: ["interaction:Patient.create"],
      test: async ctx => {
        // the URL says Patient, the body says Observation
        await ctx.fns.matchPost(
          {
            path: "Patient",
            body: {
              resourceType: "Observation",
              status: "final",
              code: {
                coding: [{ system: "http://loinc.org", code: "8867-4", display: "Heart rate" }],
              },
              valueQuantity: {
                value: 72,
                unit: "/min",
                system: "http://unitsofmeasure.org",
                code: "/min",
              },
            },
          },
          { status: 400 },
        );
      },
    },

    "create-invalid": {
      title: "[3.1.0.8] create of an invalid resource is 400 or 422 with OperationOutcome",
      spec: "http.html#create",
      quote: [
        {
          text: "400 Bad Request - resource could not be parsed or failed basic FHIR validation rules",
          spec: "http.html#Status-Codes",
        },
        {
          text: "422 Unprocessable Entity - the proposed resource violated applicable FHIR profiles or server business rules",
          spec: "http.html#Status-Codes",
        },
      ],
      features: ["interaction:Patient.create"],
      test: async ctx => {
        await ctx.fns.matchPost(
          {
            path: "Patient",
            body: {
              resourceType: "Patient",
              name: [{ family: "CrudInvalid", given: ["Test"] }],
              gender: "not-a-gender",
              birthDate: "1990-02-03",
            },
          },
          {
            status: { $enum: [400, 422] },
            body: { resourceType: "OperationOutcome" },
          },
        );
      },
    },

    // ---------------------------------------------------------------- 3.1.0.11 transaction
    transaction: {
      title: "[3.1.0.11.2] transaction Bundle resolves urn:uuid references",
      spec: "http.html#trules",
      quote:
        "When the server assigns a new id to any resource in the bundle which has a POST method as part of the processing rules above, it SHALL also update any references to that resource in the same bundle as they are processed (see about Ids in a bundle).",
      features: ["interaction:transaction"],
      test: async ctx => {
        const ptUrn = `urn:uuid:${crypto.randomUUID()}`;
        const r = await ctx.fns.post({
          path: "",
          body: {
            resourceType: "Bundle",
            type: "transaction",
            entry: [
              {
                fullUrl: ptUrn,
                resource: {
                  resourceType: "Patient",
                  name: [{ family: "CrudTransaction", given: ["Test"] }],
                  gender: "female",
                  birthDate: "1990-02-03",
                },
                request: { method: "POST", url: "Patient" },
              },
              {
                resource: {
                  resourceType: "Observation",
                  status: "final",
                  code: {
                    coding: [{ system: "http://loinc.org", code: "8867-4", display: "Heart rate" }],
                  },
                  valueQuantity: {
                    value: 72,
                    unit: "/min",
                    system: "http://unitsofmeasure.org",
                    code: "/min",
                  },
                  subject: { reference: ptUrn },
                },
                request: { method: "POST", url: "Observation" },
              },
            ],
          },
        });
        ctx.match(r, { status: 200, body: { type: "transaction-response" } });
        const patientLocation = r.body?.entry?.[0]?.response?.location;
        const obsLocation = r.body?.entry?.[1]?.response?.location;
        if (typeof patientLocation !== "string" || typeof obsLocation !== "string") {
          throw new Error(
            "Expected locations for the Patient and Observation in the transaction response",
          );
        }
        const ref = (loc: string) =>
          loc.replace(/^.*?\/?([A-Z][A-Za-z]+\/[^/]+)(\/_history.*)?$/, "$1"); // "Patient/123"
        const obs = ctx.ok(await ctx.fns.get({ path: ref(obsLocation) }));
        ctx.match(obs, { subject: { reference: ref(patientLocation) } });
      },
    },

    // ---------------------------------------------------------------- 3.1.0.12 history
    "instance-history": {
      title: "[3.1.0.12] instance history lists both versions",
      spec: "http.html#history",
      quote:
        "The return content is a Bundle with type set to history containing the specified version history, sorted with oldest versions last, and including deleted resources.",
      features: ["interaction:Patient.history-instance"],
      readOnly: true,
      fixtures: ["versioned"],
      test: async ctx => {
        await ctx.fns.matchGet(
          { path: `Patient/${ctx.fixtures.versioned.v1.id}/_history` },
          {
            status: 200,
            body: { resourceType: "Bundle", type: "history", entry: { $length: 2 } },
          },
        );
      },
    },

    "type-history": {
      title: "[3.1.0.12] _history on a type lists exactly what was written",
      spec: "http.html#history",
      quote:
        "The history interaction retrieves the history of either a particular resource, all resources of a given type, or all resources supported by the system.",
      features: ["interaction:Patient.history-type"],
      fixtures: ["empty-patients"],
      test: async ctx => {
        await ctx.fns.matchPost(
          {
            path: "Patient",
            body: {
              resourceType: "Patient",
              name: [{ family: "CrudHistory1", given: ["Test"] }],
              gender: "female",
              birthDate: "1990-02-03",
            },
          },
          { status: (s: number) => s >= 200 && s < 300 },
        );
        await ctx.fns.matchPost(
          {
            path: "Patient",
            body: {
              resourceType: "Patient",
              name: [{ family: "CrudHistory2", given: ["Test"] }],
              gender: "female",
              birthDate: "1990-02-03",
            },
          },
          { status: (s: number) => s >= 200 && s < 300 },
        );
        await ctx.fns.matchGet(
          { path: "Patient/_history" },
          {
            status: 200,
            body: { type: "history", entry: { $length: 2 } },
          },
        );
      },
    },
  },
});
