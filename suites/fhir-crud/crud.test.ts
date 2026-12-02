import { describe, test, expect } from "bun:test";
import { server, requires } from "fhirtone";

// FHIR R4 RESTful API: create / read / vread / update / delete / history, errors, Prefer, transaction.
// server.create / server.read … are the exact interactions (one request, full response) — what we check.
// server.resources.* are setup helpers (resource or throw) — used only where the interaction is not the point.

const patient = (family: string) => ({ resourceType: "Patient", name: [{ family, given: ["Test"] }], gender: "female", birthDate: "1990-02-03" });

requires("interaction:Patient.create", "interaction:Patient.read").describe("Patient lifecycle", () => {
  let id = "";
  let version = "";

  test("[http-create] create returns 201 with id, Location and meta.versionId", async () => {
    const r = await server.create(patient("CrudLifecycle"), { headers: { Prefer: "return=representation" } });
    expect(r.status).toBe(201);
    expect(r.body.resourceType).toBe("Patient");
    expect(typeof r.body.id).toBe("string");
    id = r.body.id; version = r.body.meta?.versionId;
    expect(r.headers.get("location")).toContain(`Patient/${id}`);
    expect(version).toBeTruthy();
    expect(r.body.meta?.lastUpdated).toBeTruthy();
  });

  test("[http-read] read returns 200 and the same content", async () => {
    const r = await server.read("Patient", id);
    expect(r.status).toBe(200);
    expect(r.body.id).toBe(id);
    expect(r.body.name[0].family).toBe("CrudLifecycle");
    expect(r.body.birthDate).toBe("1990-02-03");
    expect(r.headers.get("etag")).toContain(version);
  });

  requires("interaction:Patient.update").test("[http-update] update returns 200 and increments versionId", async () => {
    const r = await server.update({ ...patient("CrudUpdated"), id }, { headers: { Prefer: "return=representation" } });
    expect(r.status).toBe(200);
    expect(r.body.name[0].family).toBe("CrudUpdated");
    expect(r.body.meta.versionId).not.toBe(version);
  });

  requires("interaction:Patient.vread").test("[http-vread] vread returns the first version", async () => {
    const r = await server.vread("Patient", id, version);
    expect(r.status).toBe(200);
    expect(r.body.name[0].family).toBe("CrudLifecycle");
  });

  requires("interaction:Patient.history-instance").test("[http-history] instance history lists both versions", async () => {
    const r = await server.history("Patient", id);
    expect(r.status).toBe(200);
    expect(r.body.resourceType).toBe("Bundle");
    expect(r.body.type).toBe("history");
    expect(r.body.entry.length).toBe(2);
  });

  requires("interaction:Patient.update").test("[http-concurrency] update with a stale If-Match is 412", async () => {
    const r = await server.update({ ...patient("CrudStale"), id }, { headers: { "If-Match": `W/"${version}"` } });
    expect(r.status).toBe(412);
  });

  requires("interaction:Patient.delete").test("[http-delete] delete returns 200 or 204", async () => {
    const r = await server.delete("Patient", id);
    expect([200, 204]).toContain(r.status);
  });

  requires("interaction:Patient.delete").test("[http-delete] read after delete is 410 Gone", async () => {
    const r = await server.read("Patient", id);
    expect(r.status).toBe(410);
  });
});

requires("interaction:Patient.read").describe("errors", () => {
  test("[http-read] read of an unknown id is 404 with OperationOutcome", async () => {
    const r = await server.read("Patient", "fhirtone-does-not-exist-42");
    expect(r.status).toBe(404);
    expect(r.body?.resourceType).toBe("OperationOutcome");
  });

  requires("interaction:Patient.create").test("[http-create] create with a wrong resourceType in body is 400", async () => {
    // body says Observation, URL says Patient — so not server.create(), which takes the type from the body
    const r = await server.request("POST", "Patient", { resourceType: "Observation", status: "final", code: { text: "x" } });
    expect(r.status).toBe(400);
  });

  requires("interaction:Patient.create").test("[http-create] create of an invalid resource is 400 or 422 with OperationOutcome", async () => {
    const r = await server.create({ resourceType: "Patient", gender: "not-a-gender" });
    expect([400, 422]).toContain(r.status);
    expect(r.body?.resourceType).toBe("OperationOutcome");
  });

  test("unknown resource type is 404 or 400", async () => {
    const r = await server.read("NoSuchType", "1");
    expect([400, 404]).toContain(r.status);
  });
});

requires("interaction:Patient.create").describe("Prefer header", () => {
  test("[http-prefer] return=minimal gives an empty body", async () => {
    const r = await server.create(patient("CrudMinimal"), { headers: { Prefer: "return=minimal" } });
    expect(r.status).toBe(201);
    expect(r.text.trim()).toBe("");
  });

  test("[http-prefer] return=OperationOutcome gives an OperationOutcome", async () => {
    const r = await server.create(patient("CrudOO"), { headers: { Prefer: "return=OperationOutcome" } });
    expect(r.status).toBe(201);
    expect(r.body?.resourceType).toBe("OperationOutcome");
  });
});

requires("interaction:transaction").describe("transaction", () => {
  test("[http-transaction] transaction Bundle resolves urn:uuid references", async () => {
    const pt = "urn:uuid:11111111-1111-1111-1111-111111111111";
    const r = await server.transaction({
      resourceType: "Bundle", type: "transaction",
      entry: [
        { fullUrl: pt, resource: patient("CrudTx"), request: { method: "POST", url: "Patient" } },
        { resource: { resourceType: "Observation", status: "final", code: { text: "hr" }, subject: { reference: pt } }, request: { method: "POST", url: "Observation" } },
      ],
    });
    expect(r.status).toBe(200);
    expect(r.body.type).toBe("transaction-response");
    const ref = (loc: string) => loc.replace(/^.*?\/?([A-Z][A-Za-z]+\/[^/]+)(\/_history.*)?$/, "$1"); // "Patient/123"
    const [obsType, obsId] = ref(r.body.entry[1].response.location).split("/");
    const obs = await server.resources.read(obsType, obsId);
    expect((obs as any).subject.reference).toBe(ref(r.body.entry[0].response.location));
  });
});

// Needs an empty Patient table: truncate first.
requires("interaction:Patient.history-type").describe("type history on an empty server", () => {
  test("[http-history] _history on a type lists exactly what was written", async () => {
    await server.truncate(["Patient"]);
    await server.resources.create(patient("HistA"));
    await server.resources.create(patient("HistB"));
    const r = await server.history("Patient");
    expect(r.status).toBe(200);
    expect(r.body.type).toBe("history");
    expect(r.body.entry.length).toBe(2);
  });
});
