// Plain data. Ids are fixed; isolation comes from a clean tenant / reset, not from id prefixes.
export const patients = [
  { resourceType: "Patient", id: "ft-p1", name: [{ family: "Smith", given: ["John"] }], gender: "male",   birthDate: "1970-01-01" },
  { resourceType: "Patient", id: "ft-p2", name: [{ family: "Smith", given: ["Jane"] }], gender: "female", birthDate: "1985-06-15" },
  { resourceType: "Patient", id: "ft-p3", name: [{ family: "Smythe" }],                 gender: "female", birthDate: "2001-12-31" },
];
export const observations = [
  { resourceType: "Observation", id: "ft-o1", status: "final", subject: { reference: "Patient/ft-p1" },
    code: { coding: [{ system: "http://loinc.org", code: "8867-4" }] }, valueQuantity: { value: 72 } },
];
