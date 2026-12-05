import assert from 'node:assert/strict';
import test from 'node:test';
import { createAudit } from '../src/audit.js';
import { cleanReviews, communityStatsByMovie, isSpam } from '../src/rules/reviews.js';

const review = (id, overrides = {}) => ({
  _id: id,
  movie_id: 'm1',
  user_id: 'usr_0001',
  user_name: 'Ana',
  user_email: 'ana@example.com',
  rating: 4,
  comment: 'Great movie',
  date: new Date('2024-01-01'),
  ...overrides,
});

const idMap = new Map([['m1', 'm1'], ['old', 'm1']]);

test('spam: vacíos y textos basura sí; opiniones cortas no', () => {
  for (const text of ['', '   ', '...', '???', 'OK', '1234', 'asdfghjkl', 'N/A', 'no comment']) {
    assert.equal(isSpam(text), true, text);
  }
  for (const text of ['10/10', 'good', 'Nice', 'Great movie']) {
    assert.equal(isSpam(text), false, text);
  }
});

test('huérfanas, remapeo y votos repetidos con anónimos', () => {
  const audit = createAudit();
  const { rated } = cleanReviews(
    [
      review('a'),
      review('b', { movie_id: 'old', date: new Date('2025-01-01') }),
      review('c', { movie_id: 'nope' }),
      review('d', { user_id: '' }),
      review('e', { user_id: '' }),
    ],
    idMap,
    audit
  );
  assert.deepEqual(rated.map((item) => item._id), ['b', 'd', 'e']);
  assert.equal(audit.metrics.orphanReviewsRemoved, 1);
  assert.equal(audit.metrics.duplicateVotesResolved, 1);
  assert.equal(audit.extra.reviewsRemapped, 1);
});

test('usr_0000 se anonimiza y R8 no deduplica anónimas entre sí', () => {
  const audit = createAudit();
  const { rated } = cleanReviews(
    [review('a', { user_id: 'usr_0000' }), review('b', { user_id: 'usr_0000' }), review('c', { user_id: '' })],
    idMap,
    audit
  );
  assert.deepEqual(rated.map((item) => item.user_id), ['', '', '']);
  assert.equal(audit.metrics.duplicateVotesResolved, 0);
  assert.equal(audit.extra.usersAnonymized, 2);
  assert.deepEqual(audit.entries.map((entry) => entry.category), ['USER_ANONYMIZED', 'USER_ANONYMIZED']);
});

test('ratings en texto se convierten; inválidos quedan pendientes', () => {
  const audit = createAudit();
  const { rated, pending } = cleanReviews(
    [
      review('a', { rating: '4' }),
      review('b', { user_id: 'u2', rating: 999 }),
      review('c', { user_id: 'u3', rating: null }),
    ],
    idMap,
    audit
  );
  assert.equal(rated[0].rating, 4);
  assert.deepEqual(pending.map((item) => item._id), ['b', 'c']);
  assert.equal(audit.extra.ratingsCastFromString, 1);
});

test('communityStats redondea a dos decimales', () => {
  const stats = communityStatsByMovie([5, 4, 4].map((rating) => ({ movie_id: 'm1', rating })));
  assert.deepEqual(stats.get('m1'), { avgRating: 4.33, reviewCount: 3 });
});
