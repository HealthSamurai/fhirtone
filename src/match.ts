// match(actual, pattern) — Matcho-style partial matching, as in Aidbox (docs: reference/matcho-dsl-reference).
//   scalar           equal
//   { a: … }         actual has these keys matching (other keys ignored), recursively
//   [p1, p2]         actual array starts with items matching p1, p2 (in order; more items allowed)
//   /regex/          string matches the regex (a JS RegExp literal)
//   "#regex"         the same, written as a string (Aidbox style)
//   "present?"       not null/undefined;  "nil?" — null/undefined;  "not-blank?" — non-empty string
//   { $enum: [..] }  equal to one of;      { $one-of: [p1, p2] } — matches one of the patterns
//   { $contains: p } some item matches;     { $every: p } — every item matches
//   { $not: p }      does not match;        { $length: n } — array/string length
//   (v) => boolean   custom predicate; ctx.is has ready ones and pattern combinators (is.every(p), …)
// Returns the list of mismatches; [] = match.

export type Pattern = unknown;
/** A predicate that matches with a pattern itself (is.every, is.contains, …): reports inner mismatches with their paths. */
export type Combinator = ((v: unknown) => boolean) & { matchAt(actual: unknown, path: string, out: Mismatch[]): void };
export interface Mismatch { path: string; expected: string; actual: unknown }

const show = (v: unknown) => v instanceof RegExp ? String(v) : typeof v === "function" ? (v.name?.startsWith("is.") ? v.name : `fn ${v.name || "predicate"}`) : JSON.stringify(v);
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

export function match(actual: unknown, pattern: Pattern, path = "", out: Mismatch[] = []): Mismatch[] {
  const miss = (expected: string) => { out.push({ path: path || "(root)", expected, actual }); return out; };

  if (pattern instanceof RegExp) {
    // A pattern is reusable: global and sticky regexps must not carry a cursor between matches.
    const re = pattern.global || pattern.sticky ? new RegExp(pattern.source, pattern.flags) : pattern;
    return typeof actual === "string" && re.test(actual) ? out : miss(String(pattern));
  }
  if (typeof pattern === "function" && "matchAt" in pattern) { (pattern as Combinator).matchAt(actual, path, out); return out; }
  if (typeof pattern === "function") return (pattern as (v: unknown) => boolean)(actual) ? out : miss(show(pattern));
  if (typeof pattern === "string") {
    if (pattern === "present?") return actual != null ? out : miss("present");
    if (pattern === "nil?") return actual == null ? out : miss("nil");
    if (pattern === "not-blank?") return typeof actual === "string" && actual.trim() ? out : miss("not blank");
    if (pattern.startsWith("#")) return typeof actual === "string" && new RegExp(pattern.slice(1)).test(actual) ? out : miss(`/${pattern.slice(1)}/`);
  }
  if (pattern === null || typeof pattern !== "object") return Object.is(actual, pattern) ? out : miss(show(pattern));

  if (Array.isArray(pattern)) {
    if (!Array.isArray(actual)) return miss(`array ${show(pattern)}`);
    pattern.forEach((p, i) => i < actual.length ? match(actual[i], p, `${path}[${i}]`, out) : out.push({ path: `${path}[${i}]`, expected: show(p), actual: undefined }));
    return out;
  }

  const p = pattern as Record<string, unknown>;
  if ("$enum" in p) return (p.$enum as unknown[]).some(v => Object.is(v, actual)) ? out : miss(`one of ${show(p.$enum)}`);
  if ("$one-of" in p) return (p["$one-of"] as unknown[]).some(q => !match(actual, q).length) ? out : miss(`one of patterns ${show(p["$one-of"])}`);
  if ("$not" in p) return match(actual, p.$not).length ? out : miss(`not ${show(p.$not)}`);
  if ("$contains" in p) return Array.isArray(actual) && actual.some(x => !match(x, p.$contains).length) ? out : miss(`contains ${show(p.$contains)}`);
  if ("$every" in p) {
    if (!Array.isArray(actual)) return miss(`array, every ${show(p.$every)}`);
    actual.forEach((x, i) => match(x, p.$every, `${path}[${i}]`, out));
    return out;
  }
  if ("$length" in p) {
    const n = typeof actual === "string" || Array.isArray(actual) ? actual.length : undefined;
    if (n === undefined || n !== p.$length) miss(`length ${p.$length}`);
    const { $length: _, ...rest } = p;
    return Object.keys(rest).length ? match(actual, rest, path, out) : out;
  }
  if (!isObj(actual) && !(actual instanceof Headers)) return miss(`object ${show(pattern)}`);
  for (const [k, sub] of Object.entries(p)) {
    const v = actual instanceof Headers ? actual.get(k) ?? undefined : (actual as Record<string, unknown>)[k];
    match(v, sub, path ? `${path}.${k}` : k, out);
  }
  return out;
}

/** Human message: one line per mismatch. */
export function explain(ms: Mismatch[]): string {
  return ms.map(m => `  ${m.path}: expected ${m.expected}, got ${JSON.stringify(m.actual)?.slice(0, 200) ?? "undefined"}`).join("\n");
}
