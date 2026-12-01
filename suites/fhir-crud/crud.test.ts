import { describe, test, expect } from "bun:test";
import { server, requires } from "fhirtone";

const patient = (family: string) => ({ resourceType: "Patient", name: [{ family, given: ["Test"] }], gender: "female", birthDate: "1990-02-03" });

requires("interaction:Patient.create", "interaction:Patient.read").describe("Patient lifecycle", () => {
  let id = "";
  let version = "";

  test("[http-create] create returns 201 with id, Location and meta.versionId", async () => {
    const r = await server.callPOST("/Patient", patient("CrudLifecycle"), { headers: { Prefer: "return=representation" } });
    expect(r.status).toBe(201);
    const body = r.json();
    expect(body.resourceType).toBe("Patient");
    expect(typeof body.id).toBe("string");
    id = body.id; version = body.meta?.versionId;
    expect(r.headers.get("location")).toContain(`Patient/${id}`);
    expect(version).toBeTruthy();
    expect(body.meta?.lastUpdated).toBeTruthy();
  });

  test("[http-read] read returns 200 and the same content", async () => {
    const r = await server.callGET(`/Patient/${id}`);
    expect(r.status).toBe(200);
    const body = r.json();
    expect(body.id).toBe(id);
    expect(body.name[0].family).toBe("CrudLifecycle");
    expect(body.birthDate).toBe("1990-02-03");
    expect(r.headers.get("etag")).toBe(`W/"${body.meta?.versionId}"`);
  });

  requires("interaction:Patient.update").test("[http-update] update returns 200 and increments versionId", async () => {
    const r = await server.callPUT(`/Patient/${id}`, { ...patient("CrudUpdated"), id }, { headers: { Prefer: "return=representation" } });
    expect(r.status).toBe(200);
    const body = r.json();
    expect(body.name[0].family).toBe("CrudUpdated");
    expect(body.meta.versionId).not.toBe(version);
  });

  requires("interaction:Patient.vread").test("[http-vread] vread returns the first version", async () => {
    const r = await server.callGET(`/Patient/${id}/_history/${version}`);
    expect(r.status).toBe(200);
    expect(r.json().name[0].family).toBe("CrudLifecycle");
  });

  requires("interaction:Patient.history-instance").test("[http-history] instance history lists both versions", async () => {
    const r = await server.callGET(`/Patient/${id}/_history`);
    expect(r.status).toBe(200);
    const b = r.json();
    expect(b.resourceType).toBe("Bundle");
    expect(b.type).toBe("history");
    expect(b.entry.length).toBe(2);
  });

  requires("interaction:Patient.update").test("[http-concurrency] update with a stale If-Match is 412", async () => {
    const r = await server.callPUT(`/Patient/${id}`, { ...patient("CrudStale"), id }, { headers: { "If-Match": `W/"${version}"` } });
    expect(r.status).toBe(412);
  });

  requires("interaction:Patient.delete").test("[http-delete] delete returns 200 or 204", async () => {
    const r = await server.callDELETE(`/Patient/${id}`);
    expect([200, 204]).toContain(r.status);
  });

  requires("interaction:Patient.delete").test("[http-delete] read after delete is 410 Gone", async () => {
    const r = await server.callGET(`/Patient/${id}`);
    expect(r.status).toBe(410);
  });
});

requires("interaction:Patient.read").describe("errors", () => {
  test("[http-read] read of an unknown id is 404 with OperationOutcome", async () => {
    const r = await server.callGET("/Patient/fhirtone-does-not-exist-42");
    expect(r.status).toBe(404);
    expect(r.json().resourceType).toBe("OperationOutcome");
  });

  requires("interaction:Patient.create").test("[http-create] create with a wrong resourceType in body is 400", async () => {
    const r = await server.callPOST("/Patient", { resourceType: "Observation", status: "final", code: { text: "x" } });
    expect(r.status).toBe(400);
  });

  requires("interaction:Patient.create").test("[http-create] create of an invalid resource is 400 or 422 with OperationOutcome", async () => {
    const r = await server.callPOST("/Patient", { resourceType: "Patient", gender: "not-a-gender" });
    expect([400, 422]).toContain(r.status);
    expect(r.json().resourceType).toBe("OperationOutcome");
  });

  test("unknown resource type is 404 or 400", async () => {
    const r = await server.callGET("/NoSuchType/1");
    expect([400, 404]).toContain(r.status);
  });
});

requires("interaction:Patient.create").describe("Prefer header", () => {
  test("[http-prefer] return=minimal gives an empty body", async () => {
    const r = await server.callPOST("/Patient", patient("CrudMinimal"), { headers: { Prefer: "return=minimal" } });
    expect(r.status).toBe(201);
    expect(r.body.trim()).toBe("");
  });

  test("[http-prefer] return=OperationOutcome gives an OperationOutcome", async () => {
    const r = await server.callPOST("/Patient", patient("CrudOO"), { headers: { Prefer: "return=OperationOutcome" } });
    expect(r.status).toBe(201);
    expect(r.json().resourceType).toBe("OperationOutcome");
  });
});

requires("admin.load").describe("transaction", () => {
  test("[http-transaction] transaction Bundle resolves urn:uuid references", async () => {
    const r = await server.callPOST("/", {
      resourceType: "Bundle", type: "transaction",
      entry: [
        { fullUrl: "urn:uuid:11111111-1111-1111-1111-111111111111", resource: patient("CrudTx"), request: { method: "POST", url: "Patient" } },
        { resource: { resourceType: "Observation", status: "final", code: { text: "hr" }, subject: { reference: "urn:uuid:11111111-1111-1111-1111-111111111111" } }, request: { method: "POST", url: "Observation" } },
      ],
    });
    expect(r.status).toBe(200);
    const b = r.json();
    expect(b.type).toBe("transaction-response");
    const ref = (loc: string) => loc.replace(/^.*?\/?([A-Z][A-Za-z]+\/[^/]+)(\/_history.*)?$/, "$1"); // "Patient/123"
    const patRef = ref(b.entry[0].response.location);
    const obs = (await server.callGET("/" + ref(b.entry[1].response.location))).json();
    expect(obs.subject.reference).toBe(patRef);
  });
});

// Needs an empty server: only runs where the server can be wiped.
requires("admin.reset", "interaction:Patient.history-type").describe("type history on an empty server", () => {
  test("[http-history] _history on a type lists exactly what was written", async () => {
    await server.admin.reset();
    await server.callPOST("/Patient", patient("HistA"));
    await server.callPOST("/Patient", patient("HistB"));
    const b = (await server.callGET("/Patient/_history")).json();
    expect(b.type).toBe("history");
    expect(b.entry.length).toBe(2);
  });
});
