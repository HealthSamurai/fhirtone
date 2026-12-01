import { describe, test, beforeAll, expect } from "fhirtone";
import { patients, observations, ids, SYS, tag } from "./fixtures";

describe("Observation search", { needs: ["admin.load", "interaction:Observation.search-type"] }, () => {
  beforeAll(async ({ server }) => { await server.admin.load([...patients, ...observations]); });

  test("reference by subject", { needs: ["search:Observation.subject"], anchors: ["search-reference"] }, async ({ server }) => {
    const b = (await server.callGET("/Observation", { query: { subject: `Patient/${tag}-p1` } })).json();
    expect(ids(b)).toEqual(["o1"]);
  });
  test("chained: subject:Patient.gender", { needs: ["search:Observation.subject"], anchors: ["search-chain"] }, async ({ server }) => {
    const b = (await server.callGET("/Observation", { query: { "subject:Patient.gender": "female", identifier: `${SYS}|` } })).json();
    expect(ids(b)).toEqual(["o2"]);
  });
  test("quantity with prefix gt", { needs: ["search:Observation.value-quantity"], anchors: ["search-quantity"] }, async ({ server }) => {
    const b = (await server.callGET("/Observation", { query: { "value-quantity": "gt100", identifier: `${SYS}|` } })).json();
    expect(ids(b)).toEqual(["o2"]);
  });
  test("token code system|code", { needs: ["search:Observation.code"], anchors: ["search-token"] }, async ({ server }) => {
    const b = (await server.callGET("/Observation", { query: { code: "http://loinc.org|8867-4", identifier: `${SYS}|` } })).json();
    expect(ids(b)).toEqual(["o1", "o2"]);
  });
  test("_include Observation:subject", { needs: ["search:Observation._include"], anchors: ["search-include"] }, async ({ server }) => {
    const b = (await server.callGET("/Observation", { query: { identifier: `${SYS}|o1`, _include: "Observation:subject" } })).json();
    const modes = Object.fromEntries((b.entry ?? []).map((e: any) => [e.resource.id.replace(`${tag}-`, ""), e.search?.mode]));
    expect(modes).toEqual({ o1: "match", p1: "include" });
  });
  test("_revinclude on Patient", { needs: ["search:Patient._revinclude"], anchors: ["search-include"] }, async ({ server }) => {
    const b = (await server.callGET("/Patient", { query: { identifier: `${SYS}|p2`, _revinclude: "Observation:subject" } })).json();
    const got = (b.entry ?? []).map((e: any) => e.resource.id.replace(`${tag}-`, "")).sort();
    expect(got).toEqual(["o2", "p2"]);
  });
  test("_has reverse chain", { anchors: ["search-has"] }, async ({ server }) => {
    const b = (await server.callGET("/Patient", { query: { "_has:Observation:subject:value-quantity": "gt100", identifier: `${SYS}|` } })).json();
    expect(ids(b)).toEqual(["p2"]);
  });
});
