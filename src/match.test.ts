import { expect, test } from 'bun:test';
import { match, explain } from './match';
import { is } from './is';

test('partial objects, case-insensitive HTTP headers, and ordered array prefixes', () => {
  const actual = { headers: new Headers({ 'Content-Type': 'application/fhir+json' }), body: {
    name: [{ family: 'Park', given: ['Ada', 'Jo'] }, { family: 'Lane' }], active: true,
  } };
  expect(match(actual, { headers: { 'content-type': /fhir\+json/ }, body: { name: [{ given: ['Ada'] }] } })).toEqual([]);
  expect(explain(match(actual, { body: { name: [{ family: 'Lane', given: ['Ada', 'Jo', 'Bo'] }] } }))).toBe(
    '  body.name[0].family: expected "Lane", got "Park"\n  body.name[0].given[2]: expected "Bo", got undefined');
  expect(match({}, { optional: 'nil?' })).toEqual([]);
  expect(explain(match({}, { required: 'present?' }))).toContain('required: expected present, got undefined');
});

test('operator patterns inspect values rather than requiring exact object equality', () => {
  expect(match([{ id: 'a', status: 'final' }, { id: 'b' }], { $contains: { status: { $enum: ['final', 'draft'] } } })).toEqual([]);
  expect(match(['yes', 'yep'], { $every: { '$one-of': ['yes', '#^ye'] } })).toEqual([]);
  expect(match('yes', { $not: '#^y' })).toHaveLength(1);
  expect(match('abc', { $length: 3 })).toEqual([]);
  expect(match({ length: 3 }, { $length: 3 })).toHaveLength(1);
});

test('reusing a global or sticky RegExp does not leak lastIndex into other matches', () => {
  for (const re of [/Ada/g, /Ada/y]) {
    re.lastIndex = 1;
    expect(match(['Ada', 'Ada'], { $every: re })).toEqual([]);
    expect(re.lastIndex).toBe(1);
  }
});

test('is predicates compose and explain names and nested mismatch paths', () => {
  expect(match({ id: 'pt-7', link: 'Patient/pt-7', codes: ['x', 'y'] }, {
    id: is.Id, link: is.Reference.of('Patient'), codes: is.contains(is.oneOf('y', 'z')),
  })).toEqual([]);
  expect(is.Id('bad_id')).toBe(false);
  expect(is.length(n => n > 1)(['x', 'y'])).toBe(true);
  expect(is.length(2)({ length: 2 })).toBe(false);
  expect(is.not(is.PositiveInt)(0)).toBe(true);
  expect(explain(match({ entry: [{ fullUrl: 17 }] }, { entry: is.every({ fullUrl: is.String }) }))).toBe(
    '  entry[0].fullUrl: expected is.String, got 17');
  expect(explain(match(false, is.Number))).toBe('  (root): expected is.Number, got false');
});

test('literal equality, special strings and predicate patterns do not coerce', () => {
  expect(match(NaN, NaN)).toEqual([]);
  expect(match(-0, 0)).toHaveLength(1);
  expect(match('200', 200)).toHaveLength(1);
  expect(match(200, /200/)).toHaveLength(1);
  expect(match(201, (n: number) => n >= 200 && n < 300)).toEqual([]);
  expect(match(' ', 'not-blank?')).toHaveLength(1);
  expect(match('#tag', { $enum: ['#tag'] })).toEqual([]);
  expect(match({ headers: { Location: 'Patient/1' } }, { headers: { location: is.Present } })).toHaveLength(1);
  expect(match([], is.every(is.String))).toEqual([]);
  expect(match([], is.contains(is.String))).toHaveLength(1);
  expect(match({}, { $length: 0 })).toHaveLength(1);
  expect(match(null, [])).toHaveLength(1);
});

test('built-in predicates accept their advertised values and reject near misses', () => {
  const examples: [string, (value: unknown) => boolean, unknown, unknown][] = [
    ['String', is.String, '', 1], ['Number', is.Number, 0, Infinity], ['Boolean', is.Boolean, false, 0],
    ['Array', is.Array, [], {}], ['Object', is.Object, {}, []], ['Present', is.Present, false, null],
    ['Nil', is.Nil, undefined, ''], ['Null', is.Null, null, undefined], ['Undefined', is.Undefined, undefined, null],
    ['NotBlank', is.NotBlank, ' x ', ' '], ['NotEmpty', is.NotEmpty, {}, []],
    ['Integer', is.Integer, -1, 0.1], ['PositiveInt', is.PositiveInt, 1, 0], ['UnsignedInt', is.UnsignedInt, 0, -1],
    ['Id', is.Id, 'Ab-1.2', 'x'.repeat(65)], ['Code', is.Code, 'one two', 'one  two'],
    ['Uri', is.Uri, '', 'not one'], ['Url', is.Url, 'https://x', 'urn:uuid:x'],
    ['Uuid', is.Uuid, 'urn:uuid:00000000-0000-0000-0000-000000000000', 'uuid'],
    ['Date', is.Date, '2024-02-31', '2024-13'], ['DateTime', is.DateTime, '2024-05', '2024-05-01T10:00:00'],
    ['Instant', is.Instant, '2024-05-01T10:00:00Z', '2024'], ['DateString', is.DateString, '2024', 'today'],
    ['Reference', is.Reference, 'Patient/pt-1/_history/2', 'https://x/Patient/pt-1'],
    ['Reference.of', is.Reference.of('Patient'), 'Patient/1', 'Observation/1'],
    ['Resource()', is.Resource(), { resourceType: '' }, {}],
    ['Resource(type)', is.Resource('Patient'), { resourceType: 'Patient' }, { resourceType: 'Observation' }],
    ['OneOf', is.OneOf(200, 201), 201, '201'],
  ];
  for (const [label, p, yes, no] of examples) {
    expect(match(yes, p), label).toEqual([]);
    expect(match(no, p), label).toHaveLength(1);
  }
  for (const v of ['', null, undefined]) expect(is.NotEmpty(v)).toBe(false);
  for (const v of [0, false, ' ']) expect(is.NotEmpty(v)).toBe(true);
});

test('is.unordered: exactly these items in any order, each pattern its own item', () => {
  const rows = [{ id: 'b', n: 2 }, { id: 'a', n: 1 }];
  expect(match(rows, is.unordered([{ id: 'a' }, { id: 'b', n: 2 }]))).toEqual([]);
  expect(match(rows, is.unordered([{ id: 'a' }]))).toHaveLength(1);
  expect(match(rows, is.unordered([{ id: 'a' }, { id: 'a' }]))).toHaveLength(1);
  expect(match(rows, is.unordered([{ id: 'a' }, { id: 'c' }]))).toHaveLength(1);
  expect(match('ab', is.unordered(['a', 'b']))).toHaveLength(1);
});

test('is.all matches every pattern: an exact length and an ordered prefix together', () => {
  const entry = [{ id: 'a' }, { id: 'b' }];
  expect(match(entry, is.all(is.length(2), [{ id: 'a' }, { id: 'b' }]))).toEqual([]);
  expect(match([...entry, { id: 'c' }], is.all(is.length(2), [{ id: 'a' }, { id: 'b' }])).length).toBe(1);
});

test('is.EmptyString takes an empty or whitespace-only string and nothing else', () => {
  expect(match({ text: "" }, { text: is.EmptyString })).toEqual([]);
  expect(match({ text: " \n" }, { text: is.EmptyString })).toEqual([]);
  expect(match({ text: "{}" }, { text: is.EmptyString }).length).toBe(1);
  expect(match({ text: null }, { text: is.EmptyString }).length).toBe(1);
});
