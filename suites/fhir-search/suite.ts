import { defineSuite, type Bundle, type FHIRServer, type SearchParams } from "fhirtone";
import { makeChart } from "./fixtures";

const patient = "interaction:Patient.search-type";
const observation = "interaction:Observation.search-type";
const identifier = "search:Patient.identifier";
const family = "search:Patient.family";
const birthdate = "search:Patient.birthdate";

// Search is the behaviour under test: a failed request (even for an expected empty result) must fail the test.
async function search(server: Pick<FHIRServer, "search">, type: string, params: SearchParams) {
  const r = await server.search(type, params);
  if (r.status !== 200 || r.body?.resourceType !== "Bundle") throw new Error(`Search ${type}: expected a Bundle and HTTP 200; got ${r.status}: ${r.text.slice(0, 300)}`);
  return r.body;
}
const matches = (b: Bundle) => (b.entry ?? []).filter(e => (e.search?.mode ?? "match") === "match").map(e => e.resource?.id).sort();
const token = (p: { identifier: { system: string }[] }, value = "") => `${p.identifier[0].system}|${value}`;

export default defineSuite({
  title: "FHIR R4 search — parameter types, modifiers, prefixes, paging, includes",
  version: "1.0.0",
  spec: { canonical: "http://hl7.org/fhir/R4/search.html", version: "4.0.1" },
  fixtures: {
    chart: {
      features: ["interaction:Patient.create", "interaction:Observation.create"],
      get resources() { return makeChart(); },
    },
  },
  tests: {
    "search-result": {
      title: "[search-result] returns a searchset Bundle", fixtures: ["chart"], readOnly: true, features: [patient],
      async test({ server, fixtures: { chart }, expect }) {
        const b = await search(server, "Patient", { identifier: token(chart.p1, "p1") });
        expect(b.type).toBe("searchset");
        expect(b.entry?.[0]?.search?.mode).toBe("match");
        expect(b.entry?.[0]?.fullUrl).toBeTruthy();
        expect(b.link?.some(l => l.relation === "self")).toBe(true);
      },
    },
    "search-string.case": {
      title: "[search-string] default match is prefix, case-insensitive", fixtures: ["chart"], readOnly: true, features: [patient, family],
      async test({ server, fixtures: { chart: { p1, p2 } }, expect }) {
        const b = await search(server, "Patient", { family: p1.name[0].family.toLowerCase() });
        expect(matches(b)).toEqual([p1.id, p2.id].sort());
      },
    },
    "search-string.prefix": {
      title: "[search-string] prefix of a longer name matches", fixtures: ["chart"], readOnly: true, features: [patient, family],
      async test({ server, fixtures: { chart: { p3 } }, expect }) {
        const b = await search(server, "Patient", { family: p3.name[0].family.slice(0, 9), identifier: token(p3) });
        expect(matches(b)).toEqual([p3.id]);
      },
    },
    "search-string-exact": {
      title: "[search-string-exact] :exact is case-sensitive full match", fixtures: ["chart"], readOnly: true, features: [patient, family],
      async test({ server, fixtures: { chart: { p1, p2 } }, expect }) {
        const name = p1.name[0].family;
        expect(matches(await search(server, "Patient", { "family:exact": name }))).toEqual([p1.id, p2.id].sort());
        expect(matches(await search(server, "Patient", { "family:exact": name.toLowerCase() }))).toEqual([]);
      },
    },
    "search-string-contains": {
      title: "[search-string-contains] :contains matches the middle", fixtures: ["chart"], readOnly: true, features: [patient, family],
      async test({ server, fixtures: { chart: { p3 } }, expect }) {
        const b = await search(server, "Patient", { "family:contains": p3.name[0].family.slice(2) });
        expect(matches(b)).toEqual([p3.id]);
      },
    },
    "search-token.identifier": {
      title: "[search-token] identifier system|value", fixtures: ["chart"], readOnly: true, features: [patient, identifier],
      async test({ server, fixtures: { chart: { p2 } }, expect }) {
        expect(matches(await search(server, "Patient", { identifier: token(p2, "p2") }))).toEqual([p2.id]);
      },
    },
    "search-token.gender": {
      title: "[search-token] code without system (gender) AND identifier system|", fixtures: ["chart"], readOnly: true, features: [patient, "search:Patient.gender", identifier],
      async test({ server, fixtures: { chart: { p2, p3 } }, expect }) {
        expect(matches(await search(server, "Patient", { gender: "female", identifier: token(p2) }))).toEqual([p2.id, p3.id].sort());
      },
    },
    "search-token-not": {
      title: "[search-token-not] :not modifier", fixtures: ["chart"], readOnly: true, features: [patient, "search:Patient.gender", identifier],
      async test({ server, fixtures: { chart: { p1 } }, expect }) {
        expect(matches(await search(server, "Patient", { "gender:not": "female", identifier: token(p1) }))).toEqual([p1.id]);
      },
    },
    "search-token.active": {
      title: "[search-token] boolean token (active=false)", fixtures: ["chart"], readOnly: true, features: [patient, "search:Patient.active", identifier],
      async test({ server, fixtures: { chart: { p3 } }, expect }) {
        expect(matches(await search(server, "Patient", { active: "false", identifier: token(p3) }))).toEqual([p3.id]);
      },
    },
    "search-date.day": {
      title: "[search-date] eq by day", fixtures: ["chart"], readOnly: true, features: [patient, birthdate, identifier],
      async test({ server, fixtures: { chart: { p2 } }, expect }) {
        expect(matches(await search(server, "Patient", { birthdate: "1985-06-15", identifier: token(p2) }))).toEqual([p2.id]);
      },
    },
    "search-date.year": {
      title: "[search-date] eq by year is a range", fixtures: ["chart"], readOnly: true, features: [patient, birthdate, identifier],
      async test({ server, fixtures: { chart: { p2 } }, expect }) {
        expect(matches(await search(server, "Patient", { birthdate: "1985", identifier: token(p2) }))).toEqual([p2.id]);
      },
    },
    "search-prefix.ge-lt": {
      title: "[search-prefix] prefixes ge / lt", fixtures: ["chart"], readOnly: true, features: [patient, birthdate, identifier],
      async test({ server, fixtures: { chart: { p1, p2, p3 } }, expect }) {
        const system = token(p1);
        expect(matches(await search(server, "Patient", { birthdate: "ge1985-01-01", identifier: system }))).toEqual([p2.id, p3.id].sort());
        expect(matches(await search(server, "Patient", { birthdate: "lt1985-01-01", identifier: system }))).toEqual([p1.id]);
      },
    },
    "search-prefix.range": {
      title: "[search-prefix] range by two params (AND)", fixtures: ["chart"], readOnly: true, features: [patient, birthdate, identifier],
      async test({ server, fixtures: { chart: { p2 } }, expect }) {
        const b = await search(server, "Patient", { birthdate: ["gt1980", "lt2000"], identifier: token(p2) });
        expect(matches(b)).toEqual([p2.id]);
      },
    },
    "search-or": {
      title: "[search-or] OR with comma", fixtures: ["chart"], readOnly: true, features: [patient, identifier],
      async test({ server, fixtures: { chart: { p1, p3 } }, expect }) {
        const b = await search(server, "Patient", { identifier: [token(p1, "p1"), token(p3, "p3")].join(",") });
        expect(matches(b)).toEqual([p1.id, p3.id].sort());
      },
    },
    "search-id": {
      title: "[search-id] _id", fixtures: ["chart"], readOnly: true, features: [patient, identifier],
      async test({ server, fixtures: { chart: { p2 } }, expect }) {
        expect(matches(await search(server, "Patient", { _id: p2.id }))).toEqual([p2.id]);
      },
    },
    "search-missing": {
      title: "[search-missing] :missing=true", fixtures: ["chart"], readOnly: true, features: [patient, identifier, birthdate],
      async test({ server, fixtures: { chart: { p1 } }, expect }) {
        expect(matches(await search(server, "Patient", { identifier: token(p1), "birthdate:missing": "true" }))).toEqual([]);
      },
    },
    "search-paging": {
      title: "[search-paging] _count and next link", fixtures: ["chart"], readOnly: true, features: [patient, identifier],
      async test({ server, fixtures: { chart: { p1 } }, expect }) {
        const b = await search(server, "Patient", { identifier: token(p1), _count: 2 });
        expect(b.entry).toHaveLength(2);
        const next = b.link?.find(l => l.relation === "next")?.url;
        if (!next) throw new Error("First page has no next link");
        const r = await server.request<Bundle>("GET", next);
        expect(r.status).toBe(200);
        expect(r.body?.entry).toHaveLength(1);
      },
    },
    "search-sort": {
      title: "[search-sort] _sort by birthdate descending", fixtures: ["chart"], readOnly: true, features: [patient, identifier, birthdate],
      async test({ server, fixtures: { chart: { p1, p2, p3 } }, expect }) {
        const b = await search(server, "Patient", { identifier: token(p1), _sort: "-birthdate" });
        expect(b.entry?.map(e => e.resource?.id)).toEqual([p3.id, p2.id, p1.id]);
      },
    },
    "search-summary": {
      title: "[search-summary] _summary=count gives total and no entries", fixtures: ["chart"], readOnly: true, features: [patient, identifier],
      async test({ server, fixtures: { chart: { p1 } }, expect }) {
        const b = await search(server, "Patient", { identifier: token(p1), _summary: "count" });
        expect(b.total).toBe(3);
        expect(b.entry ?? []).toEqual([]);
      },
    },
    "search-elements": {
      title: "[search-elements] _elements limits returned elements", fixtures: ["chart"], readOnly: true, features: [patient, identifier],
      async test({ server, fixtures: { chart: { p1 } }, expect }) {
        const b = await search(server, "Patient", { identifier: token(p1, "p1"), _elements: "gender" });
        expect(b.entry?.[0]?.resource?.gender).toBe("male");
        expect(b.entry?.[0]?.resource?.birthDate).toBeUndefined();
      },
    },
    "search-strict": {
      title: "[search-strict] unknown parameter with Prefer: handling=strict is 400", fixtures: ["chart"], readOnly: true, features: [patient],
      async test({ server, expect }) {
        const r = await server.search("Patient", { "fhirtone-no-such-param": "x" }, { headers: { Prefer: "handling=strict" } });
        expect(r.status).toBe(400);
      },
    },
    "search-reference": {
      title: "[search-reference] reference by subject", fixtures: ["chart"], readOnly: true, features: [observation, "search:Observation.subject"],
      async test({ server, fixtures: { chart: { p1, o1 } }, expect }) {
        expect(matches(await search(server, "Observation", { subject: `Patient/${p1.id}` }))).toEqual([o1.id]);
      },
    },
    "search-chain": {
      title: "[search-chain] chained: subject:Patient.gender", fixtures: ["chart"], readOnly: true, features: [observation, "search:Observation.subject"],
      async test({ server, fixtures: { chart: { o2 } }, expect }) {
        const b = await search(server, "Observation", { "subject:Patient.gender": "female", identifier: token(o2) });
        expect(matches(b)).toEqual([o2.id]);
      },
    },
    "search-quantity": {
      title: "[search-quantity] quantity with prefix gt", fixtures: ["chart"], readOnly: true, features: [observation, "search:Observation.value-quantity"],
      async test({ server, fixtures: { chart: { o2 } }, expect }) {
        expect(matches(await search(server, "Observation", { "value-quantity": "gt100", identifier: token(o2) }))).toEqual([o2.id]);
      },
    },
    "search-token.code": {
      title: "[search-token] token code system|code", fixtures: ["chart"], readOnly: true, features: [observation, "search:Observation.code"],
      async test({ server, fixtures: { chart: { o1, o2 } }, expect }) {
        const b = await search(server, "Observation", { code: "http://loinc.org|8867-4", identifier: token(o1) });
        expect(matches(b)).toEqual([o1.id, o2.id].sort());
      },
    },
    "search-include.forward": {
      title: "[search-include] _include Observation:subject", fixtures: ["chart"], readOnly: true, features: [observation, "search:Observation._include"],
      async test({ server, fixtures: { chart: { o1, p1 } }, expect }) {
        const b = await search(server, "Observation", { identifier: token(o1, "o1"), _include: "Observation:subject" });
        const modes = b.entry?.map(e => `${e.resource?.resourceType}/${e.resource?.id}:${e.search?.mode}`).sort();
        expect(modes).toEqual([`Observation/${o1.id}:match`, `Patient/${p1.id}:include`]);
      },
    },
    "search-include.reverse": {
      title: "[search-include] _revinclude on Patient", fixtures: ["chart"], readOnly: true, features: [observation, "search:Patient._revinclude"],
      async test({ server, fixtures: { chart: { o2, p2 } }, expect }) {
        const b = await search(server, "Patient", { identifier: token(p2, "p2"), _revinclude: "Observation:subject" });
        const got = b.entry?.map(e => `${e.resource?.resourceType}/${e.resource?.id}`).sort();
        expect(got).toEqual([`Observation/${o2.id}`, `Patient/${p2.id}`]);
      },
    },
    "search-has": {
      title: "[search-has] _has reverse chain", fixtures: ["chart"], readOnly: true, features: [observation],
      async test({ server, fixtures: { chart: { p2 } }, expect }) {
        const b = await search(server, "Patient", { "_has:Observation:subject:value-quantity": "gt100", identifier: token(p2) });
        expect(matches(b)).toEqual([p2.id]);
      },
    },
  },
});
