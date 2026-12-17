# Matching responses with `ctx.match`

In a [native test](testsuite.md), `ctx.match(actual, pattern)` returns nothing on success and throws on mismatch. Use it with a [server response](server.md), its body, or any other value. Assert only the part the specification promises.

```ts
// An answer of a REST helper (docs/testsuite.md): status is a number, the body is already parsed.
ctx.match(await ctx.fns.post({ path: "Patient", body: { resourceType: "Patient", gender: "female" } }), {
  status: 201,
  headers: { Location: /Patient\/[^/]+/ },
});
```

## How a pattern is read

| Pattern | Rule |
|---|---|
| `{ body: { id: 'p1' } }` | Recursive partial object. Extra keys are ignored; a missing key is read as `undefined`. Keys are case-sensitive **except on an actual `Headers` instance**, where `get` is case-insensitive. |
| `[{ id: 'a' }, { id: 'b' }]` | Ordered **prefix**, starting at index 0. Extra trailing items are fine; a shorter array fails at the missing index. `[]` matches any array, not just an empty one. |
| `201`, `false`, `null`, ordinary strings | `Object.is`, without coercion (`'201'` is not `201`). This rule is for primitives, not object equality. Use `ctx.expect(x).toEqual(y)` for a whole object or array. |
| `/pattern/i` | Tests **strings only**; not implicitly anchored. Global/sticky expressions start fresh on each match and do not advance the caller's `lastIndex`. |
| `value => boolean` | Synchronous predicate called with the actual value, including `undefined` if absent. Truthy passes. Do not use an async predicate: a Promise is truthy. |
| `'present?'`, `'nil?'`, `'not-blank?'`, `'#^Patient/'` | Special strings: non-nullish, nullish, nonblank string, or JS regex source after `#`. To require the literal string `'#tag'`, use `is.OneOf('#tag')` or `{ $enum: ['#tag'] }`. |

JSON patterns also support `{ $enum: [a,b] }` (literal `Object.is`), `{ '$one-of': [p,q] }` (patterns), `{ $not: p }`, `{ $contains: p }` (any array item), `{ $every: p }` (all array items) and `{ $length: n }` (array/string length). Use operators as standalone patterns; they are controls, not literal field names.

## `ctx.is` reference

In the tables `is` means `ctx.is`, `Pred = (value: unknown) => boolean`, `p` is any match pattern. **Pass a predicate** (`id: is.Id`); calling it (`is.Id('abc')`) gives a boolean literal instead. The direct predicates below all have signature `(value: unknown) => boolean`.

| Direct predicate(s) | Accepts |
|---|---|
| `String`, `Number`, `Boolean` | JS string; finite JS number; JS boolean. |
| `Array`, `Object` | Array; non-null object other than an array (not restricted to plain JSON objects). |
| `Present`, `Nil`, `Null`, `Undefined` | Neither null nor undefined; either; exactly null; exactly undefined. |
| `NotBlank`, `NotEmpty` | `NotBlank` requires a string with non-whitespace content. `NotEmpty` rejects `null`, `undefined`, `''`, `[]`, **not** `0`, `false`, `' '` or `{}`. |
| `Integer`, `PositiveInt`, `UnsignedInt` | JS integer; integer > 0; integer ≥ 0. |
| `Id`, `Code` | 1–64 ASCII letters/digits, `-` or `.`; non-whitespace tokens separated by single spaces, no leading/trailing whitespace. |
| `Uri`, `Url`, `Uuid` | Any whitespace-free string (even empty); `scheme://` followed by non-whitespace; hexadecimal UUID in 8-4-4-4-12 form with optional `urn:uuid:` prefix. |
| `Date`, `DateTime`, `Instant`, `DateString` | Lexical format checks, not calendar validation. `Date` allows year, year-month, or full date. `DateTime` also allows a full date with hours, minutes, seconds, optional fraction and required zone. `Instant` requires that full timestamp; `DateString` accepts the same forms as `DateTime`. |
| `Reference` | Relative `Type/id`, optionally `/_history/versionId`. Not an absolute URL or a `{ reference: ... }` object. |

| Factory signature | Result |
|---|---|
| `Reference.of(type: string): Pred` | Relative reference of that resource type. |
| `Resource(type?: string): Pred` | Object with a string `resourceType`, or the given type. Not a FHIR validator. |
| `OneOf(...values: unknown[]): Pred` | Literal alternatives (`Array.includes`, not deep equality). E.g. `is.OneOf(200, 201)`. |
| `oneOf(...patterns: unknown[]): Pred` | Any alternative **pattern** matches. Unlike `OneOf`, can compare partial objects or apply regexes. |
| `every(p): Pred`, `contains(p): Pred` | Array with all/some matching items. `every` passes an empty array; `contains` requires at least one match. |
| `not(p): Pred`, `length(n: number \| ((n: number) => boolean)): Pred` | Pattern does not match; string or array has the given length or length satisfying the predicate. |

## Recipes and failure output

```ts
const { match, is } = ctx;
match(response, { status: is.OneOf(200, 201), headers: { 'Content-Type': /json/i } });
// Search results need not be sorted. This does not assume the Patient is first.
match(bundle, { type: 'searchset', entry: is.contains({ resource: { resourceType: 'Patient', id: pt.id } }) });
// A batch/transaction response, by contrast, must preserve entry order.
match(bundleResponse, { entry: [{ response: { status: /^201\b/ } }, { response: { status: /^200\b/ } }] });
match(bundleResponse.entry, is.length(2)); // prefix alone does not enforce the count
// Require at least one error issue; other issues and fields may be present.
match(errorResponse, { status: 404, body: { resourceType: 'OperationOutcome', issue: is.contains({ severity: 'error' }) } });
```

The matcher collects failed paths in traversal order. For `ctx.match({status: 201, body: {id: 7}}, {status: 200, body: {id: ctx.is.Id}})` the error message is:

```text
match: 2 mismatches
  status: expected 200, got 201
  body.id: expected is.Id, got 7
```

A single mismatch starts with `match: 1 mismatch`; the root is `(root)`. Nested arrays use paths such as `entry[0].fullUrl`. The report may append stack frames and test notes. See the [executable examples](../src/match.test.ts).
