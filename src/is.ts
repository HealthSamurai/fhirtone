// Ready-made predicates for ctx.match: { name: ctx.is.String, birthDate: ctx.is.Date }.
// Each is a named function, so a mismatch reads "expected is.String, got 5".
// FHIR primitive formats follow the R4 regexes (http://hl7.org/fhir/R4/datatypes.html).

import { match, type Combinator, type Mismatch } from "./match";

const named = (name: string, f: (v: unknown) => boolean) => Object.defineProperty(f, "name", { value: `is.${name}` });
/** A predicate built from patterns; its mismatches come with the inner paths. */
const comb = (name: string, matchAt: (actual: unknown, path: string, out: Mismatch[]) => void): Combinator => {
  const f = named(name, v => { const o: Mismatch[] = []; matchAt(v, "", o); return !o.length; }) as Combinator;
  f.matchAt = matchAt;
  return f;
};
const label = (p: unknown) => typeof p === "function" ? (p.name || "fn") : p instanceof RegExp ? String(p) : JSON.stringify(p);
const at = (path: string, i: number) => `${path}[${i}]`;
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
  Null: named("Null", v => v === null),
  Undefined: named("Undefined", v => v === undefined),
  NotBlank: named("NotBlank", v => typeof v === "string" && v.trim() !== ""),
  /** A string with nothing but whitespace in it: an empty body, text: is.EmptyString. */
  EmptyString: named("EmptyString", v => typeof v === "string" && v.trim() === ""),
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
  /** Any FHIR date-ish string: date, dateTime or instant ("2024", "2024-05", "2024-05-01", "2024-05-01T10:00:00Z"). */
  DateString: re("DateString", /^([0-9]([0-9]([0-9][1-9]|[1-9]0)|[1-9]00)|[1-9]000)(-(0[1-9]|1[0-2])(-(0[1-9]|[1-2][0-9]|3[0-1])(T([01][0-9]|2[0-3]):[0-5][0-9]:([0-5][0-9]|60)(\.[0-9]+)?(Z|(\+|-)((0[0-9]|1[0-3]):[0-5][0-9]|14:00)))?)?)?$/),
  /** "Patient/123" (relative literal reference); is.Reference("Patient") checks the type too. */
  Reference: Object.assign(re("Reference", /^[A-Z][A-Za-z]+\/[A-Za-z0-9\-.]{1,64}(\/_history\/[A-Za-z0-9\-.]{1,64})?$/),
    { of: (type: string) => re(`Reference(${type})`, new RegExp(`^${type}/[A-Za-z0-9\\-.]{1,64}(/_history/[A-Za-z0-9\\-.]{1,64})?$`)) }),
  /** A FHIR resource of this type: is.Resource("Patient"). */
  Resource: (type?: string) => named(`Resource(${type ?? ""})`, v => !!v && typeof v === "object" && (type ? (v as { resourceType?: string }).resourceType === type : typeof (v as { resourceType?: string }).resourceType === "string")),
  /** Equal to one of the values: is.OneOf(200, 201). */
  OneOf: (...vs: unknown[]) => named(`OneOf(${vs.map(v => JSON.stringify(v)).join(",")})`, v => vs.includes(v)),

  // Pattern combinators — the function form of $every, $contains, $one-of, $not, $length.
  /** Array where every item matches the pattern: telecom: is.every({ system: is.String }). */
  every: (p: unknown) => comb(`every(${label(p)})`, (a, path, out) => {
    if (!Array.isArray(a)) { out.push({ path: path || "(root)", expected: `array, every ${label(p)}`, actual: a }); return; }
    a.forEach((x, i) => match(x, p, at(path, i), out));
  }),
  /** Array where some item matches: identifier: is.contains({ system: "urn:mrn" }). */
  contains: (p: unknown) => comb(`contains(${label(p)})`, (a, path, out) => {
    if (!Array.isArray(a) || !a.some(x => !match(x, p).length)) out.push({ path: path || "(root)", expected: `is.contains(${label(p)})`, actual: a });
  }),
  /** Matches at least one of the patterns: is.oneOf(is.Date, is.DateTime). */
  oneOf: (...ps: unknown[]) => comb(`oneOf(${ps.map(label).join(", ")})`, (a, path, out) => {
    if (!ps.some(p => !match(a, p).length)) out.push({ path: path || "(root)", expected: `is.oneOf(${ps.map(label).join(", ")})`, actual: a });
  }),
  /** Matches every one of the patterns: entry: is.all(is.length(3), [{ resource: { id: "a" } }, …]). */
  all: (...ps: unknown[]) => comb(`all(${ps.map(label).join(", ")})`, (a, path, out) => {
    for (const p of ps) match(a, p, path, out);
  }),
  /** Does not match: gender: is.not("unknown"). */
  not: (p: unknown) => comb(`not(${label(p)})`, (a, path, out) => {
    if (!match(a, p).length) out.push({ path: path || "(root)", expected: `is.not(${label(p)})`, actual: a });
  }),
  /** Array of exactly these items in any order, each pattern matched by its own item: rows a spec leaves unordered.
   *  body: is.unordered([{ id: "p1" }, { id: "p2" }]) — no more, no fewer items. */
  unordered: (ps: unknown[]) => comb(`unordered(${label(ps)})`, (a, path, out) => {
    if (!Array.isArray(a)) { out.push({ path: path || "(root)", expected: `array of ${ps.length} items in any order`, actual: a }); return; }
    if (a.length !== ps.length) { out.push({ path: path || "(root)", expected: `${ps.length} items in any order: ${label(ps)}`, actual: a }); return; }
    const free = a.map((_, i) => i);
    for (const p of ps) {
      const k = free.findIndex(i => !match(a[i], p).length);
      if (k < 0) out.push({ path: path || "(root)", expected: `an item matching ${label(p)}`, actual: a });
      else free.splice(k, 1);
    }
  }),
  /** Array or string of this length (a number or a predicate): entry: is.length(2). */
  length: (n: number | ((n: number) => boolean)) => comb(`length(${label(n)})`, (a, path, out) => {
    const len = typeof a === "string" || Array.isArray(a) ? a.length : undefined;
    if (typeof len !== "number" || (typeof n === "number" ? len !== n : !n(len))) out.push({ path: path || "(root)", expected: `is.length(${label(n)})`, actual: a });
  }),
};

export type Is = typeof is;
