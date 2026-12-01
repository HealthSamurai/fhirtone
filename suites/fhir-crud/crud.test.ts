import { describe, test, beforeAll, expect } from "fhirtone";

const patient = (family: string) => ({ resourceType: "Patient", name: [{ family, given: ["Test"] }], gender: "female", birthDate: "1990-02-03" });

describe("Patient lifecycle", { needs: ["interaction:Patient.create", "interaction:Patient.read"] }, () => {
  let id = "";
  let version = "";

  test("create returns 201 with id, Location and meta.versionId", { anchors: ["http-create"] }, async ({ server, check }) => {
    const r = await server.callPOST("/Patient", patient("CrudLifecycle"), { headers: { Prefer: "return=representation" } });
    expect(r.status).toBe(201);
    const body = r.json();
    expect(body.resourceType).toBe("Patient");
    expect(typeof body.id).toBe("string");
    id = body.id; version = body.meta?.versionId;
    check("Location header points to the new resource", (r.headers.get("location") ?? "").includes(`Patient/${id}`), r.headers.get("location"));
    check("meta.versionId is set", !!version, body.meta);
    check("meta.lastUpdated is set", !!body.meta?.lastUpdated, body.meta);
  });

  test("read returns 200 and the same content", { anchors: ["http-read"] }, async ({ server, check }) => {
    const r = await server.callGET(`/Patient/${id}`);
    expect(r.status).toBe(200);
    const body = r.json();
    expect(body.id).toBe(id);
    expect(body.name[0].family).toBe("CrudLifecycle");
    expect(body.birthDate).toBe("1990-02-03");
    check("ETag header is W/\"<versionId>\"", r.headers.get("etag") === `W/"${body.meta?.versionId}"`, r.headers.get("etag"));
  });

  test("update returns 200 and increments versionId", { needs: ["interaction:Patient.update"], anchors: ["http-update"] }, async ({ server }) => {
    const r = await server.callPUT(`/Patient/${id}`, { ...patient("CrudUpdated"), id }, { headers: { Prefer: "return=representation" } });
    expect(r.status).toBe(200);
    const body = r.json();
    expect(body.name[0].family).toBe("CrudUpdated");
    expect(body.meta.versionId).not.toBe(version);
  });

  test("vread returns the first version", { needs: ["interaction:Patient.vread"], anchors: ["http-vread"] }, async ({ server }) => {
    const r = await server.callGET(`/Patient/${id}/_history/${version}`);
    expect(r.status).toBe(200);
    expect(r.json().name[0].family).toBe("CrudLifecycle");
  });

  test("instance history lists both versions", { needs: ["interaction:Patient.history-instance"], anchors: ["http-history"] }, async ({ server }) => {
    const r = await server.callGET(`/Patient/${id}/_history`);
    expect(r.status).toBe(200);
    const b = r.json();
    expect(b.resourceType).toBe("Bundle");
    expect(b.type).toBe("history");
    expect(b.entry.length).toBe(2);
  });

  test("update with a stale If-Match is 412", { needs: ["interaction:Patient.update"], anchors: ["http-concurrency"] }, async ({ server }) => {
    const r = await server.callPUT(`/Patient/${id}`, { ...patient("CrudStale"), id }, { headers: { "If-Match": `W/"${version}"` } });
    expect(r.status).toBe(412);
  });

  test("delete returns 200 or 204", { needs: ["interaction:Patient.delete"], anchors: ["http-delete"] }, async ({ server }) => {
    const r = await server.callDELETE(`/Patient/${id}`);
    expect([200, 204]).toContain(r.status);
  });

  test("read after delete is 410 Gone", { needs: ["interaction:Patient.delete"], anchors: ["http-delete"] }, async ({ server }) => {
    const r = await server.callGET(`/Patient/${id}`);
    expect(r.status).toBe(410);
  });
});

describe("errors", { needs: ["interaction:Patient.read"] }, () => {
  test("read of an unknown id is 404 with OperationOutcome", { anchors: ["http-read"] }, async ({ server }) => {
    const r = await server.callGET("/Patient/fhirtone-does-not-exist-42");
    expect(r.status).toBe(404);
    expect(r.json().resourceType).toBe("OperationOutcome");
  });

  test("create with a wrong resourceType in body is 400", { needs: ["interaction:Patient.create"], anchors: ["http-create"] }, async ({ server }) => {
    const r = await server.callPOST("/Patient", { resourceType: "Observation", status: "final", code: { text: "x" } });
    expect(r.status).toBe(400);
  });

  test("create of an invalid resource is 400 or 422 with OperationOutcome", { needs: ["interaction:Patient.create"], anchors: ["http-create"] }, async ({ server }) => {
    const r = await server.callPOST("/Patient", { resourceType: "Patient", gender: "not-a-gender" });
    expect([400, 422]).toContain(r.status);
    expect(r.json().resourceType).toBe("OperationOutcome");
  });

  test("unknown resource type is 404 or 400", async ({ server }) => {
    const r = await server.callGET("/NoSuchType/1");
    expect([400, 404]).toContain(r.status);
  });
});

describe("Prefer header", { needs: ["interaction:Patient.create"] }, () => {
  test("return=minimal gives an empty body", { anchors: ["http-prefer"] }, async ({ server }) => {
    const r = await server.callPOST("/Patient", patient("CrudMinimal"), { headers: { Prefer: "return=minimal" } });
    expect(r.status).toBe(201);
    expect(r.body.trim()).toBe("");
  });

  test("return=OperationOutcome gives an OperationOutcome", { anchors: ["http-prefer"] }, async ({ server }) => {
    const r = await server.callPOST("/Patient", patient("CrudOO"), { headers: { Prefer: "return=OperationOutcome" } });
    expect(r.status).toBe(201);
    expect(r.json().resourceType).toBe("OperationOutcome");
  });
});

describe("transaction", { needs: ["admin.load"] }, () => {
  test("transaction Bundle resolves urn:uuid references", { anchors: ["http-transaction"] }, async ({ server }) => {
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
    const patLoc = b.entry[0].response.location as string;
    const obsLoc = b.entry[1].response.location as string;
    const obs = (await server.callGET("/" + obsLoc.split("/_history")[0])).json();
    expect(obs.subject.reference).toBe(patLoc.split("/_history")[0]);
  });
});
