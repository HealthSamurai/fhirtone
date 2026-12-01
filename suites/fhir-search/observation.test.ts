import { describe, test, beforeAll, expect } from "bun:test";
import { server, requires } from "fhirtone";
import { patients, observations, ids, SYS, tag } from "./fixtures";

requires("admin.load", "interaction:Observation.search-type").describe("Observation search", () => {
  beforeAll(async () => { await server.admin.load([...patients, ...observations]); });

  requires("search:Observation.subject").test("[search-reference] reference by subject", async () => {
    const b = (await server.callGET("/Observation", { query: { subject: `Patient/${tag}-p1` } })).json();
    expect(ids(b)).toEqual(["o1"]);
  });
  requires("search:Observation.subject").test("[search-chain] chained: subject:Patient.gender", async () => {
    const b = (await server.callGET("/Observation", { query: { "subject:Patient.gender": "female", identifier: `${SYS}|` } })).json();
    expect(ids(b)).toEqual(["o2"]);
  });
  requires("search:Observation.value-quantity").test("[search-quantity] quantity with prefix gt", async () => {
    const b = (await server.callGET("/Observation", { query: { "value-quantity": "gt100", identifier: `${SYS}|` } })).json();
    expect(ids(b)).toEqual(["o2"]);
  });
  requires("search:Observation.code").test("[search-token] token code system|code", async () => {
    const b = (await server.callGET("/Observation", { query: { code: "http://loinc.org|8867-4", identifier: `${SYS}|` } })).json();
    expect(ids(b)).toEqual(["o1", "o2"]);
  });
  requires("search:Observation._include").test("[search-include] _include Observation:subject", async () => {
    const b = (await server.callGET("/Observation", { query: { identifier: `${SYS}|o1`, _include: "Observation:subject" } })).json();
    const modes = Object.fromEntries((b.entry ?? []).map((e: any) => [e.resource.id.replace(`${tag}-`, ""), e.search?.mode]));
    expect(modes).toEqual({ o1: "match", p1: "include" });
  });
  requires("search:Patient._revinclude").test("[search-include] _revinclude on Patient", async () => {
    const b = (await server.callGET("/Patient", { query: { identifier: `${SYS}|p2`, _revinclude: "Observation:subject" } })).json();
    const got = (b.entry ?? []).map((e: any) => e.resource.id.replace(`${tag}-`, "")).sort();
    expect(got).toEqual(["o2", "p2"]);
  });
  test("[search-has] _has reverse chain", async () => {
    const b = (await server.callGET("/Patient", { query: { "_has:Observation:subject:value-quantity": "gt100", identifier: `${SYS}|` } })).json();
    expect(ids(b)).toEqual(["p2"]);
  });
});
