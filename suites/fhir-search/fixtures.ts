// Run-unique data so the suite works on a shared server without reset.
export const tag = `ft${Date.now().toString(36)}`;
export const SYS = `http://fhirtone.test/${tag}`;
export const fam = (s: string) => `${s}${tag}`;   // e.g. "Smithft1abc" — prefix searches still work

export const patients = [
  { resourceType: "Patient", id: `${tag}-p1`, identifier: [{ system: SYS, value: "p1" }], name: [{ family: fam("Smith"), given: ["John"] }], gender: "male", birthDate: "1970-01-01", active: true },
  { resourceType: "Patient", id: `${tag}-p2`, identifier: [{ system: SYS, value: "p2" }], name: [{ family: fam("Smith"), given: ["Jane"] }], gender: "female", birthDate: "1985-06-15", active: true },
  { resourceType: "Patient", id: `${tag}-p3`, identifier: [{ system: SYS, value: "p3" }], name: [{ family: fam("Smythe"), given: ["Ann"] }], gender: "female", birthDate: "2001-12-31", active: false },
];
export const observations = [
  { resourceType: "Observation", id: `${tag}-o1`, identifier: [{ system: SYS, value: "o1" }], status: "final",
    code: { coding: [{ system: "http://loinc.org", code: "8867-4", display: "Heart rate" }] },
    subject: { reference: `Patient/${tag}-p1` }, effectiveDateTime: "2024-03-01T10:00:00Z", valueQuantity: { value: 72, unit: "/min", system: "http://unitsofmeasure.org", code: "/min" } },
  { resourceType: "Observation", id: `${tag}-o2`, identifier: [{ system: SYS, value: "o2" }], status: "final",
    code: { coding: [{ system: "http://loinc.org", code: "8867-4", display: "Heart rate" }] },
    subject: { reference: `Patient/${tag}-p2` }, effectiveDateTime: "2024-03-02T10:00:00Z", valueQuantity: { value: 110, unit: "/min", system: "http://unitsofmeasure.org", code: "/min" } },
];
export const ids = (bundle: any) => (bundle.entry ?? []).filter((e: any) => (e.search?.mode ?? "match") === "match").map((e: any) => e.resource.id.replace(`${tag}-`, "")).sort();
