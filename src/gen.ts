// Test data generators: ctx.gen.patient({ id: "pt-1", gender: "male" }) → a valid Patient.
// Defaults are valid R4 resources; fields passed in override them (shallow). Generated values are unique per run
// (a family name carries the run tag), so tests can find their own data on a shared server.
import type { Resource } from "./types";

type Partial_ = Record<string, unknown>;

export interface Gen {
  /** Unique id/name part for this run and server, e.g. "r7f3a-2". */
  uid(prefix?: string): string;
  patient(over?: Partial_): Resource;
  observation(over?: Partial_ & { subject?: string | { reference: string } }): Resource;
  encounter(over?: Partial_ & { subject?: string | { reference: string } }): Resource;
  organization(over?: Partial_): Resource;
  practitioner(over?: Partial_): Resource;
  /** Any type: { resourceType, ...over }. */
  resource(type: string, over?: Partial_): Resource;
  /** A transaction Bundle of POSTs with urn:uuid fullUrls, so references between entries resolve. */
  transaction(resources: Resource[]): Resource;
}

const ref = (r: string | { reference: string } | undefined) => typeof r === "string" ? { reference: r } : r;

export function makeGen(tag: string): Gen {
  let n = 0;
  const uid = (prefix = "") => `${prefix}${tag}-${++n}`;
  return {
    uid,
    patient: (over = {}) => ({
      resourceType: "Patient", name: [{ family: uid("Fam"), given: ["Test"] }], gender: "female", birthDate: "1990-02-03", ...over,
    }),
    observation: ({ subject, ...over } = {}) => ({
      resourceType: "Observation", status: "final",
      code: { coding: [{ system: "http://loinc.org", code: "8867-4", display: "Heart rate" }] },
      valueQuantity: { value: 72, unit: "/min", system: "http://unitsofmeasure.org", code: "/min" },
      ...(subject ? { subject: ref(subject) } : {}), ...over,
    }),
    encounter: ({ subject, ...over } = {}) => ({
      resourceType: "Encounter", status: "finished",
      class: { system: "http://terminology.hl7.org/CodeSystem/v3-ActCode", code: "AMB" },
      ...(subject ? { subject: ref(subject) } : {}), ...over,
    }),
    organization: (over = {}) => ({ resourceType: "Organization", name: uid("Org "), active: true, ...over }),
    practitioner: (over = {}) => ({ resourceType: "Practitioner", name: [{ family: uid("Doc"), given: ["Test"] }], ...over }),
    resource: (type, over = {}) => ({ resourceType: type, ...over }),
    transaction: resources => ({
      resourceType: "Bundle", type: "transaction",
      entry: resources.map(r => ({ fullUrl: `urn:uuid:${crypto.randomUUID()}`, resource: r, request: { method: "POST", url: r.resourceType } })),
    }),
  };
}
