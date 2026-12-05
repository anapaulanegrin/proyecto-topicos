import assert from 'node:assert/strict';
import test from 'node:test';
import { createAudit } from '../src/audit.js';
import { deduplicateMovies } from '../src/rules/movies.js';

const movie = (id, overrides = {}) => ({
  _id: id,
  title: 'Thirst',
  year: 2009,
  imdb: { id: 1, votes: 10 },
  ...overrides,
});

const winnersOf = (movies) =>
  deduplicateMovies(movies, createAudit())
    .movies.map((winner) => winner._id)
    .sort();

test('gana el documento más completo y se construye el mapa', () => {
  const audit = createAudit();
  const { movies, idMap } = deduplicateMovies([movie('a'), movie('b', { plot: 'x' })], audit);
  assert.deepEqual(movies.map((winner) => winner._id), ['b']);
  assert.equal(idMap.get('a'), 'b');
  assert.equal(audit.metrics.moviesDeduplicated, 1);
});

test('desempate por votos y luego por _id', () => {
  assert.deepEqual(winnersOf([movie('a'), movie('b', { imdb: { id: 1, votes: 99 } })]), ['b']);
  assert.deepEqual(winnersOf([movie('b'), movie('a')]), ['a']);
});

test('la clave ignora tildes, mayúsculas y espacios', () => {
  assert.equal(winnersOf([movie('a', { title: 'Amélie' }), movie('b', { title: ' AMELIE ' })]).length, 1);
});

test('homónimas con distinto imdb.id no se fusionan', () => {
  assert.equal(winnersOf([movie('a'), movie('b', { imdb: { id: 2 } })]).length, 2);
});

test('sin imdb.id: se fusiona solo si el grupo tiene un único id', () => {
  const withoutId = (id) => movie(id, { imdb: { votes: 1 } });
  assert.equal(winnersOf([movie('a'), withoutId('b')]).length, 1);
  assert.equal(winnersOf([movie('a'), movie('b', { imdb: { id: 2 } }), withoutId('c')]).length, 3);
  assert.equal(winnersOf([withoutId('a'), withoutId('b')]).length, 2);
});
