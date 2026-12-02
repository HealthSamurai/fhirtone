// Ready-made predicates for ctx.match: { name: ctx.is.String, birthDate: ctx.is.Date }.
// Each is a named function, so a mismatch reads "expected is.String, got 5".
// FHIR primitive formats follow the R4 regexes (http://hl7.org/fhir/R4/datatypes.html).

const named = (name: string, f: (v: unknown) => boolean) => Object.defineProperty(f, "name", { value: `is.${name}` });
const re = (name: string, r: RegExp) => named(name, v => typeof v === "string" && r.test(v));

export const is = {
  // JS types
  String: named("String", v => typeof v === "string"),
  Number: named("Number", v => typeof v === "number" && Number.isFinite(v)),
  Boolean: named("Boolean", v => typeof v === "boolean"),
  Array: named("Array", v => Array.isArray(v)),
  Object: named("Object", v => !!v && typeof v === "object" && !Array.isArray(v)),
  // presence
  Present: named("Present", v => v != null),
  Nil: named("Nil", v => v == null),
  NotBlank: named("NotBlank", v => typeof v === "string" && v.trim() !== ""),
  NotEmpty: named("NotEmpty", v => Array.isArray(v) ? v.length > 0 : v != null && v !== ""),
  // FHIR primitives
  Integer: named("Integer", v => Number.isInteger(v)),
  PositiveInt: named("PositiveInt", v => Number.isInteger(v) && (v as number) > 0),
  UnsignedInt: named("UnsignedInt", v => Number.isInteger(v) && (v as number) >= 0),
  Id: re("Id", /^[A-Za-z0-9\-.]{1,64}$/),
  Code: re("Code", /^[^\s]+( [^\s]+)*$/),
  Uri: re("Uri", /^\S*$/),
  Url: re("Url", /^[a-z][a-z0-9+.-]*:\/\/\S+$/i),
  Uuid: re("Uuid", /^(urn:uuid:)?[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i),
  Date: re("Date", /^([0-9]([0-9]([0-9][1-9]|[1-9]0)|[1-9]00)|[1-9]000)(-(0[1-9]|1[0-2])(-(0[1-9]|[1-2][0-9]|3[0-1]))?)?$/),
  DateTime: re("DateTime", /^([0-9]([0-9]([0-9][1-9]|[1-9]0)|[1-9]00)|[1-9]000)(-(0[1-9]|1[0-2])(-(0[1-9]|[1-2][0-9]|3[0-1])(T([01][0-9]|2[0-3]):[0-5][0-9]:([0-5][0-9]|60)(\.[0-9]+)?(Z|(\+|-)((0[0-9]|1[0-3]):[0-5][0-9]|14:00)))?)?)?$/),
  Instant: re("Instant", /^([0-9]([0-9]([0-9][1-9]|[1-9]0)|[1-9]00)|[1-9]000)-(0[1-9]|1[0-2])-(0[1-9]|[1-2][0-9]|3[0-1])T([01][0-9]|2[0-3]):[0-5][0-9]:([0-5][0-9]|60)(\.[0-9]+)?(Z|(\+|-)((0[0-9]|1[0-3]):[0-5][0-9]|14:00))$/),
  /** "Patient/123" (relative literal reference); is.Reference("Patient") checks the type too. */
  Reference: Object.assign(re("Reference", /^[A-Z][A-Za-z]+\/[A-Za-z0-9\-.]{1,64}(\/_history\/[A-Za-z0-9\-.]{1,64})?$/),
    { of: (type: string) => re(`Reference(${type})`, new RegExp(`^${type}/[A-Za-z0-9\\-.]{1,64}(/_history/[A-Za-z0-9\\-.]{1,64})?$`)) }),
  /** A FHIR resource of this type: is.Resource("Patient"). */
  Resource: (type?: string) => named(`Resource(${type ?? ""})`, v => !!v && typeof v === "object" && (type ? (v as { resourceType?: string }).resourceType === type : typeof (v as { resourceType?: string }).resourceType === "string")),
  /** Any of the predicates/values: is.OneOf(200, 201). */
  OneOf: (...vs: unknown[]) => named(`OneOf(${vs.map(v => JSON.stringify(v)).join(",")})`, v => vs.includes(v)),
};

export type Is = typeof is;
