// Core FHIR search. Written against the abstraction: server.callGET + server.admin.load.
// Runs unchanged on aidbox, hapi, sof-js (sof-js has no search ⇒ whole file "unsupported").
import { describe, test, setup, expect } from "fhirtone";
import { patients, observations } from "./fixtures/patients";

const ids = (bundle: any) => (bundle.entry ?? []).map((e: any) => e.resource.id).sort();

describe("Patient search", { needs: ["load", "interaction:Patient.search-type"], isolation: "clean" }, () => {
  setup(async ({ server }) => { await server.admin.load([...patients, ...observations]); });

  test("search returns a searchset Bundle", { anchors: ["search-bundle"] }, async ({ server }) => {
    const res = await server.callGET("/Patient");
    expect(res.status).toBe(200);
    const b = await res.json();
    expect(b.resourceType).toBe("Bundle");
    expect(b.type).toBe("searchset");
  });

  test("string param matches by prefix, case-insensitive", { needs: ["search:Patient.family"] }, async ({ server }) => {
    const b = await (await server.callGET("/Patient", { query: { family: "smi" } })).json();
    expect(ids(b)).toEqual(["ft-p1", "ft-p2"]);   // "Smythe" does not start with "smi"
  });

  test(":exact modifier", { needs: ["search:Patient.family"] }, async ({ server }) => {
    const b = await (await server.callGET("/Patient", { query: { "family:exact": "Smith" } })).json();
    expect(ids(b)).toEqual(["ft-p1", "ft-p2"]);
  });

  test("token param", { needs: ["search:Patient.gender"] }, async ({ server }) => {
    const b = await (await server.callGET("/Patient", { query: { gender: "female" } })).json();
    expect(ids(b)).toEqual(["ft-p2", "ft-p3"]);
  });

  test("date prefixes ge / lt", { needs: ["search:Patient.birthdate"] }, async ({ server, check }) => {
    const ge = ids(await (await server.callGET("/Patient", { query: { birthdate: "ge1985-01-01" } })).json());
    const lt = ids(await (await server.callGET("/Patient", { query: { birthdate: "lt1985-01-01" } })).json());
    check("ge1985 → p2,p3", JSON.stringify(ge) === '["ft-p2","ft-p3"]', ge);   // soft checks: both reported
    check("lt1985 → p1",    JSON.stringify(lt) === '["ft-p1"]', lt);
  });

  test("AND of two params", async ({ server }) => {
    const b = await (await server.callGET("/Patient", { query: { family: "Smith", gender: "female" } })).json();
    expect(ids(b)).toEqual(["ft-p2"]);
  });

  test("_count limits page size and gives a next link", { needs: ["search:_count"] }, async ({ server }) => {
    const b = await (await server.callGET("/Patient", { query: { _count: "1" } })).json();
    expect(b.entry).toHaveLength(1);
    expect(b.link.find((l: any) => l.relation === "next")).toBeDefined();
  });

  test("_include pulls referenced resources", { needs: ["search:Observation._include"] }, async ({ server }) => {
    const b = await (await server.callGET("/Observation", { query: { _include: "Observation:subject" } })).json();
    const modes = Object.fromEntries(b.entry.map((e: any) => [e.resource.id, e.search?.mode]));
    expect(modes).toEqual({ "ft-o1": "match", "ft-p1": "include" });
  });

  test("unknown param with Prefer: handling=strict is 400", async ({ server }) => {
    const res = await server.callGET("/Patient", { query: { nosuchparam: "x" }, headers: { Prefer: "handling=strict" } });
    expect(res.status).toBe(400);
    expect((await res.json()).resourceType).toBe("OperationOutcome");
  });
});
