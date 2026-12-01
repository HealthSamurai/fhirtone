import { describe, test, beforeAll, expect } from "fhirtone";
import { patients, observations, ids, fam, SYS, tag } from "./fixtures";

describe("Patient search", { needs: ["admin.load", "interaction:Patient.search-type"] }, () => {
  beforeAll(async ({ server }) => { await server.admin.load([...patients, ...observations]); });

  test("returns a searchset Bundle", { anchors: ["search-result"] }, async ({ server, check }) => {
    const r = await server.callGET("/Patient", { query: { identifier: `${SYS}|p1` } });
    expect(r.status).toBe(200);
    const b = r.json();
    expect(b.resourceType).toBe("Bundle");
    expect(b.type).toBe("searchset");
    check("entry.search.mode = match", b.entry?.[0]?.search?.mode === "match", b.entry?.[0]?.search);
    check("entry.fullUrl is present", !!b.entry?.[0]?.fullUrl);
    check("Bundle.link self is present", !!b.link?.find((l: any) => l.relation === "self"));
  });

  describe("string", { needs: ["search:Patient.family"] }, () => {
    test("default match is prefix, case-insensitive", { anchors: ["search-string"] }, async ({ server }) => {
      const b = (await server.callGET("/Patient", { query: { family: fam("smith").toLowerCase() } })).json();
      expect(ids(b)).toEqual(["p1", "p2"]);
    });
    test("prefix of a longer name matches", { anchors: ["search-string"] }, async ({ server }) => {
      const b = (await server.callGET("/Patient", { query: { family: "Smythe" + tag.slice(0, 3), _count: "50" } })).json();
      expect(ids(b)).toEqual(["p3"]);
    });
    test(":exact is case-sensitive full match", { anchors: ["search-string-exact"] }, async ({ server }) => {
      const hit = (await server.callGET("/Patient", { query: { "family:exact": fam("Smith") } })).json();
      const miss = (await server.callGET("/Patient", { query: { "family:exact": fam("smith") } })).json();
      expect(ids(hit)).toEqual(["p1", "p2"]);
      expect(ids(miss)).toEqual([]);
    });
    test(":contains matches the middle", { anchors: ["search-string-contains"] }, async ({ server }) => {
      const b = (await server.callGET("/Patient", { query: { "family:contains": "ythe" + tag } })).json();
      expect(ids(b)).toEqual(["p3"]);
    });
  });

  describe("token", () => {
    test("identifier system|value", { needs: ["search:Patient.identifier"], anchors: ["search-token"] }, async ({ server }) => {
      const b = (await server.callGET("/Patient", { query: { identifier: `${SYS}|p2` } })).json();
      expect(ids(b)).toEqual(["p2"]);
    });
    test("code without system (gender) AND identifier system|", { needs: ["search:Patient.gender", "search:Patient.identifier"], anchors: ["search-token"] }, async ({ server }) => {
      const b = (await server.callGET("/Patient", { query: { gender: "female", identifier: `${SYS}|` } })).json();
      expect(ids(b)).toEqual(["p2", "p3"]);
    });
    test(":not modifier", { needs: ["search:Patient.gender", "search:Patient.identifier"], anchors: ["search-token-not"] }, async ({ server }) => {
      const b = (await server.callGET("/Patient", { query: { "gender:not": "female", identifier: `${SYS}|` } })).json();
      expect(ids(b)).toEqual(["p1"]);
    });
    test("boolean token (active=false)", { needs: ["search:Patient.active", "search:Patient.identifier"], anchors: ["search-token"] }, async ({ server }) => {
      const b = (await server.callGET("/Patient", { query: { active: "false", identifier: `${SYS}|` } })).json();
      expect(ids(b)).toEqual(["p3"]);
    });
  });

  describe("date", { needs: ["search:Patient.birthdate", "search:Patient.identifier"] }, () => {
    const q = (birthdate: string | string[]) => ({ birthdate, identifier: `${SYS}|` });
    test("eq by day", { anchors: ["search-date"] }, async ({ server }) => {
      expect(ids((await server.callGET("/Patient", { query: q("1985-06-15") })).json())).toEqual(["p2"]);
    });
    test("eq by year is a range", { anchors: ["search-date"] }, async ({ server }) => {
      expect(ids((await server.callGET("/Patient", { query: q("1985") })).json())).toEqual(["p2"]);
    });
    test("prefixes ge / lt", { anchors: ["search-prefix"] }, async ({ server, check }) => {
      const ge = ids((await server.callGET("/Patient", { query: q("ge1985-01-01") })).json());
      const lt = ids((await server.callGET("/Patient", { query: q("lt1985-01-01") })).json());
      check("ge1985-01-01 → p2, p3", JSON.stringify(ge) === '["p2","p3"]', ge);
      check("lt1985-01-01 → p1", JSON.stringify(lt) === '["p1"]', lt);
    });
    test("range by two params (AND)", { anchors: ["search-prefix"] }, async ({ server }) => {
      expect(ids((await server.callGET("/Patient", { query: q(["gt1980", "lt2000"]) })).json())).toEqual(["p2"]);
    });
  });

  describe("composition", { needs: ["search:Patient.identifier"] }, () => {
    test("OR with comma", { anchors: ["search-or"] }, async ({ server }) => {
      const b = (await server.callGET("/Patient", { query: { identifier: `${SYS}|p1,${SYS}|p3` } })).json();
      expect(ids(b)).toEqual(["p1", "p3"]);
    });
    test("_id", { anchors: ["search-id"] }, async ({ server }) => {
      const b = (await server.callGET("/Patient", { query: { _id: `${tag}-p2` } })).json();
      expect(ids(b)).toEqual(["p2"]);
    });
    test(":missing=true", { needs: ["search:Patient.birthdate"], anchors: ["search-missing"] }, async ({ server }) => {
      const b = (await server.callGET("/Patient", { query: { identifier: `${SYS}|`, "birthdate:missing": "true" } })).json();
      expect(ids(b)).toEqual([]);
    });
  });

  describe("result control", { needs: ["search:Patient.identifier"] }, () => {
    test("_count and next link", { anchors: ["search-paging"] }, async ({ server }) => {
      const b = (await server.callGET("/Patient", { query: { identifier: `${SYS}|`, _count: "2" } })).json();
      expect(b.entry.length).toBe(2);
      const next = b.link?.find((l: any) => l.relation === "next")?.url;
      expect(next).toBeTruthy();
      const b2 = (await server.call("GET", next)).json();
      expect(b2.entry.length).toBe(1);
    });
    test("_sort by birthdate descending", { needs: ["search:Patient.birthdate"], anchors: ["search-sort"] }, async ({ server }) => {
      const b = (await server.callGET("/Patient", { query: { identifier: `${SYS}|`, _sort: "-birthdate" } })).json();
      expect(b.entry.map((e: any) => e.resource.id.replace(`${tag}-`, ""))).toEqual(["p3", "p2", "p1"]);
    });
    test("_summary=count gives total and no entries", { anchors: ["search-summary"] }, async ({ server }) => {
      const b = (await server.callGET("/Patient", { query: { identifier: `${SYS}|`, _summary: "count" } })).json();
      expect(b.total).toBe(3);
      expect(b.entry ?? []).toEqual([]);
    });
    test("_elements limits returned elements", { anchors: ["search-elements"] }, async ({ server }) => {
      const b = (await server.callGET("/Patient", { query: { identifier: `${SYS}|p1`, _elements: "gender" } })).json();
      const p = b.entry[0].resource;
      expect(p.gender).toBe("male");
      expect(p.birthDate).toBeUndefined();
    });
  });

  test("unknown parameter with Prefer: handling=strict is 400", { anchors: ["search-strict"] }, async ({ server }) => {
    const r = await server.callGET("/Patient", { query: { "fhirtone-no-such-param": "x" }, headers: { Prefer: "handling=strict" } });
    expect(r.status).toBe(400);
  });
});
