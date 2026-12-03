// Generate a fresh namespace even when two runs share a process and a FHIR server.
// The native fixture loader resolves @p1/@p2 to the IDs assigned by that server.
export function makeChart() {
  const tag = crypto.randomUUID();
  const system = `http://fhirtone.test/${tag}`;
  const patient = (value: string, family: string, given: string, gender: string, birthDate: string, active: boolean) => ({
    resourceType: "Patient", identifier: [{ system, value }], name: [{ family: family + tag, given: [given] }], gender, birthDate, active,
  });
  const observation = (value: string, reference: string, effectiveDateTime: string, rate: number) => ({
    resourceType: "Observation", identifier: [{ system, value }], status: "final",
    code: { coding: [{ system: "http://loinc.org", code: "8867-4", display: "Heart rate" }] },
    subject: { reference }, effectiveDateTime,
    valueQuantity: { value: rate, unit: "/min", system: "http://unitsofmeasure.org", code: "/min" },
  });
  return {
    p1: patient("p1", "Smith", "John", "male", "1970-01-01", true),
    p2: patient("p2", "Smith", "Jane", "female", "1985-06-15", true),
    p3: patient("p3", "Smythe", "Ann", "female", "2001-12-31", false),
    o1: observation("o1", "@p1", "2024-03-01T10:00:00Z", 72),
    o2: observation("o2", "@p2", "2024-03-02T10:00:00Z", 110),
  };
}
