import assert from 'node:assert/strict';
import test from 'node:test';
import { METRIC_KEYS } from '../src/audit.js';
import { curate } from '../src/pipeline.js';

test('el resumen usa las 11 métricas y el detalle no expone correos', async () => {
  const movies = [
    {
      _id: 'm1',
      title: ' Thirst ',
      year: '2009è',
      genres: 'Drama / War',
      imdb: { id: 1, rating: '7', votes: '1,000' },
    },
  ];
  const base = { movie_id: 'm1', user_name: 'Ana', user_email: 'secreto@example.com', date: 'yesterday' };
  const reviews = [
    { ...base, _id: 'r1', user_id: 'u1', rating: null, comment: 'Great' },
    { ...base, _id: 'r2', user_id: 'u2', rating: '3', comment: 'ok' },
    { ...base, _id: 'r3', user_id: 'u3', rating: 5, comment: 'Superb' },
  ];

  const result = await curate(movies, reviews, null, { enabled: false });

  assert.deepEqual(Object.keys(result.summary.metrics), METRIC_KEYS);
  assert.equal(METRIC_KEYS.length, 11);
  assert.equal(result.summary.reviewsFinal, 1);
  assert.deepEqual(result.summary.extra.ratingsUnresolvedByReason, { NO_API_KEY: 1 });
  assert.deepEqual(result.movies[0].communityStats, { avgRating: 5, reviewCount: 1 });
  assert.ok(!JSON.stringify(result.auditEntries).includes('secreto@example.com'));
});
