import assert from 'node:assert/strict';
import test from 'node:test';
import {
  normalizeGenres,
  parseDate,
  parseImdbRating,
  parseImdbVotes,
  parseRuntime,
  parseYear,
} from '../src/rules/normalize.js';

test('años corruptos', () => {
  assert.equal(parseYear('1981è'), 1981);
  assert.equal(parseYear(-1994), 1994);
  assert.equal(parseYear('circa 1934'), 1934);
  assert.equal(parseYear('2006–2012'), 2006);
  assert.equal(parseYear('sin año'), null);
  assert.equal(parseYear(null), null);
});

test('duraciones', () => {
  assert.equal(parseRuntime('120 min'), 120);
  assert.equal(parseRuntime('1h 25m'), 85);
  assert.equal(parseRuntime('0h 16m'), 16);
  assert.equal(parseRuntime(-94), null);
  assert.equal(parseRuntime(''), null);
});

test('géneros', () => {
  assert.deepEqual(normalizeGenres('Action, Drama'), ['Action', 'Drama']);
  assert.deepEqual(normalizeGenres([' Drama ', 'Drama', 'Comedy|War']), ['Drama', 'Comedy', 'War']);
  assert.deepEqual(normalizeGenres(undefined), []);
});

test('rating y votos de IMDb', () => {
  assert.equal(parseImdbRating('7.2'), 7.2);
  assert.equal(parseImdbRating(''), null);
  assert.equal(parseImdbRating(70), null);
  assert.equal(parseImdbVotes('1,234'), 1234);
  assert.equal(parseImdbVotes(''), null);
});

test('fechas', () => {
  const day = (value) => parseDate(value).date?.toISOString().slice(0, 10) ?? null;
  assert.equal(day('16/08/2026'), '2026-08-16');
  assert.equal(day('08/16/2026'), '2026-08-16');
  assert.equal(day('01/09/2024'), '2024-09-01');
  assert.equal(parseDate('01/09/2024').kind, 'ambiguous');
  assert.equal(day('31/02/2024'), null);
  assert.equal(day('circa 2023'), null);
  assert.equal(day('yesterday'), null);
  assert.equal(day(1707057516000), '2024-02-04');
  assert.equal(day('2015-08-31 00:12:23.713000000'), '2015-08-31');
});
