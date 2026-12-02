// Generator types describe the JSON we actually construct, not a FHIR schema.
import type { Resource } from "./types";

type Fields = Record<string, unknown>;
type Subject = string | { reference: string };
const ref = (r: Subject) => typeof r === "string" ? { reference: r } : r;

/** Shallow merge: an override replaces the type as well as the value of its field. */
function generator<D extends Resource>(defaults: () => D) {
  function generate(): D;
  function generate<O extends Fields>(over: O): Omit<D, keyof O> & O;
  function generate(over?: Fields) { return { ...defaults(), ...over }; }
  return generate;
}

function withSubject<D extends Resource>(defaults: () => D) {
  function generate(): D;
  function generate<O extends Fields & { subject?: Subject }>(over: O): Omit<D, keyof O> & Omit<O, "subject"> &
    (O extends { subject: Subject } ? { subject: { reference: string } } : { subject?: { reference: string } });
  function generate({ subject, ...over }: Fields & { subject?: Subject } = {}) {
    return { ...defaults(), ...(subject ? { subject: ref(subject) } : {}), ...over };
  }
  return generate;
}

/** Build custom resource JSON without a catalogue of resource types. */
function resource<K extends string>(type: K): { resourceType: K };
function resource<K extends string, O extends Fields>(type: K, over: O): Omit<O, "resourceType"> & { resourceType: K };
function resource(type: string, over?: Fields) { return { ...over, resourceType: type }; }

export type Gen = ReturnType<typeof makeGen>;

export function makeGen(tag: string) {
  let n = 0;
  const uid = (prefix = "") => `${prefix}${tag}-${++n}`;
  return {
    uid,
    patient: generator(() => ({
      resourceType: "Patient", name: [{ family: uid("Fam"), given: ["Test"] }], gender: "female", birthDate: "1990-02-03",
    })),
    observation: withSubject(() => ({
      resourceType: "Observation", status: "final",
      code: { coding: [{ system: "http://loinc.org", code: "8867-4", display: "Heart rate" }] },
      valueQuantity: { value: 72, unit: "/min", system: "http://unitsofmeasure.org", code: "/min" },
    })),
    encounter: withSubject(() => ({
      resourceType: "Encounter", status: "finished",
      class: { system: "http://terminology.hl7.org/CodeSystem/v3-ActCode", code: "AMB" },
    })),
    organization: generator(() => ({ resourceType: "Organization", name: uid("Org "), active: true })),
    practitioner: generator(() => ({ resourceType: "Practitioner", name: [{ family: uid("Doc"), given: ["Test"] }] })),
    resource,
    transaction(resources: Resource[]) {
      return { resourceType: "Bundle" as const, type: "transaction" as const, entry: resources.map(resource => ({
        fullUrl: `urn:uuid:${crypto.randomUUID()}`, resource, request: { method: "POST", url: resource.resourceType },
      })) };
    },
  };
}
