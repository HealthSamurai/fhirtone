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
