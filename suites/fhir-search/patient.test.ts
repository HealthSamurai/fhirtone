import { describe, test, beforeAll, expect } from "bun:test";
import { server, requires } from "fhirtone";
import { patients, observations, ids, fam, SYS, tag } from "./fixtures";

requires("admin.load", "interaction:Patient.search-type").describe("Patient search", () => {
  beforeAll(async () => { await server.admin.load([...patients, ...observations]); });

  test("[search-result] returns a searchset Bundle", async () => {
    const r = await server.callGET("/Patient", { query: { identifier: `${SYS}|p1` } });
    expect(r.status).toBe(200);
    const b = r.json();
    expect(b.resourceType).toBe("Bundle");
    expect(b.type).toBe("searchset");
    expect(b.entry?.[0]?.search?.mode).toBe("match");
    expect(b.entry?.[0]?.fullUrl).toBeTruthy();
    expect(b.link?.find((l: any) => l.relation === "self")).toBeTruthy();
  });

  requires("search:Patient.family").describe("string", () => {
    test("[search-string] default match is prefix, case-insensitive", async () => {
      const b = (await server.callGET("/Patient", { query: { family: fam("smith").toLowerCase() } })).json();
      expect(ids(b)).toEqual(["p1", "p2"]);
    });
    test("[search-string] prefix of a longer name matches", async () => {
      const b = (await server.callGET("/Patient", { query: { family: "Smythe" + tag.slice(0, 3), identifier: `${SYS}|` } })).json();
      expect(ids(b)).toEqual(["p3"]);
    });
    test("[search-string-exact] :exact is case-sensitive full match", async () => {
      const hit = (await server.callGET("/Patient", { query: { "family:exact": fam("Smith") } })).json();
      const miss = (await server.callGET("/Patient", { query: { "family:exact": fam("smith") } })).json();
      expect(ids(hit)).toEqual(["p1", "p2"]);
      expect(ids(miss)).toEqual([]);
    });
    test("[search-string-contains] :contains matches the middle", async () => {
      const b = (await server.callGET("/Patient", { query: { "family:contains": "ythe" + tag } })).json();
      expect(ids(b)).toEqual(["p3"]);
    });
  });

  describe("token", () => {
    requires("search:Patient.identifier").test("[search-token] identifier system|value", async () => {
      const b = (await server.callGET("/Patient", { query: { identifier: `${SYS}|p2` } })).json();
      expect(ids(b)).toEqual(["p2"]);
    });
    requires("search:Patient.gender", "search:Patient.identifier").test("[search-token] code without system (gender) AND identifier system|", async () => {
      const b = (await server.callGET("/Patient", { query: { gender: "female", identifier: `${SYS}|` } })).json();
      expect(ids(b)).toEqual(["p2", "p3"]);
    });
    requires("search:Patient.gender", "search:Patient.identifier").test("[search-token-not] :not modifier", async () => {
      const b = (await server.callGET("/Patient", { query: { "gender:not": "female", identifier: `${SYS}|` } })).json();
      expect(ids(b)).toEqual(["p1"]);
    });
    requires("search:Patient.active", "search:Patient.identifier").test("[search-token] boolean token (active=false)", async () => {
      const b = (await server.callGET("/Patient", { query: { active: "false", identifier: `${SYS}|` } })).json();
      expect(ids(b)).toEqual(["p3"]);
    });
  });

  requires("search:Patient.birthdate", "search:Patient.identifier").describe("date", () => {
    const q = (birthdate: string | string[]) => ({ birthdate, identifier: `${SYS}|` });
    test("[search-date] eq by day", async () => {
      expect(ids((await server.callGET("/Patient", { query: q("1985-06-15") })).json())).toEqual(["p2"]);
    });
    test("[search-date] eq by year is a range", async () => {
      expect(ids((await server.callGET("/Patient", { query: q("1985") })).json())).toEqual(["p2"]);
    });
    test("[search-prefix] prefixes ge / lt", async () => {
      const ge = ids((await server.callGET("/Patient", { query: q("ge1985-01-01") })).json());
      const lt = ids((await server.callGET("/Patient", { query: q("lt1985-01-01") })).json());
      expect(ge).toEqual(["p2", "p3"]);
      expect(lt).toEqual(["p1"]);
    });
    test("[search-prefix] range by two params (AND)", async () => {
      expect(ids((await server.callGET("/Patient", { query: q(["gt1980", "lt2000"]) })).json())).toEqual(["p2"]);
    });
  });

  requires("search:Patient.identifier").describe("composition", () => {
    test("[search-or] OR with comma", async () => {
      const b = (await server.callGET("/Patient", { query: { identifier: `${SYS}|p1,${SYS}|p3` } })).json();
      expect(ids(b)).toEqual(["p1", "p3"]);
    });
    test("[search-id] _id", async () => {
      const b = (await server.callGET("/Patient", { query: { _id: `${tag}-p2` } })).json();
      expect(ids(b)).toEqual(["p2"]);
    });
    requires("search:Patient.birthdate").test("[search-missing] :missing=true", async () => {
      const b = (await server.callGET("/Patient", { query: { identifier: `${SYS}|`, "birthdate:missing": "true" } })).json();
      expect(ids(b)).toEqual([]);
    });
  });

  requires("search:Patient.identifier").describe("result control", () => {
    test("[search-paging] _count and next link", async () => {
      const b = (await server.callGET("/Patient", { query: { identifier: `${SYS}|`, _count: "2" } })).json();
      expect(b.entry.length).toBe(2);
      const next = b.link?.find((l: any) => l.relation === "next")?.url;
      expect(next).toBeTruthy();
      const b2 = (await server.call("GET", next)).json();
      expect(b2.entry.length).toBe(1);
    });
    requires("search:Patient.birthdate").test("[search-sort] _sort by birthdate descending", async () => {
      const b = (await server.callGET("/Patient", { query: { identifier: `${SYS}|`, _sort: "-birthdate" } })).json();
      expect(b.entry.map((e: any) => e.resource.id.replace(`${tag}-`, ""))).toEqual(["p3", "p2", "p1"]);
    });
    test("[search-summary] _summary=count gives total and no entries", async () => {
      const b = (await server.callGET("/Patient", { query: { identifier: `${SYS}|`, _summary: "count" } })).json();
      expect(b.total).toBe(3);
      expect(b.entry ?? []).toEqual([]);
    });
    test("[search-elements] _elements limits returned elements", async () => {
      const b = (await server.callGET("/Patient", { query: { identifier: `${SYS}|p1`, _elements: "gender" } })).json();
      const p = b.entry[0].resource;
      expect(p.gender).toBe("male");
      expect(p.birthDate).toBeUndefined();
    });
  });

  test("[search-strict] unknown parameter with Prefer: handling=strict is 400", async () => {
    const r = await server.callGET("/Patient", { query: { "fhirtone-no-such-param": "x" }, headers: { Prefer: "handling=strict" } });
    expect(r.status).toBe(400);
  });
});
