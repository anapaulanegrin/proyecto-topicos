import assert from 'node:assert/strict';
import test from 'node:test';
import { APICallError } from 'ai';
import { imputeRatings } from '../src/llm.js';

const items = (n) => Array.from({ length: n }, (_, i) => ({ reviewId: `r${i}`, comment: 'x' }));
const noSleep = { sleep: async () => {} };
const rate = (batch) => batch.map(({ reviewId }) => ({ reviewId, rating: 4, justification: 'ok' }));

test('lotes de 25 y guardrail sobre ids ajenos y rangos', async () => {
  const sizes = [];
  const { accepted, unresolved } = await imputeRatings(
    items(30),
    async (batch) => {
      sizes.push(batch.length);
      return [
        { reviewId: 'inventado', rating: 5, justification: '' },
        { reviewId: batch[0].reviewId, rating: 9, justification: '' },
        ...rate(batch),
      ];
    },
    noSleep
  );
  assert.deepEqual(sizes, [25, 5]);
  assert.equal(accepted.size, 30);
  assert.equal(accepted.get('r0').rating, 4);
  assert.equal(accepted.has('inventado'), false);
  assert.equal(unresolved.size, 0);
});

test('reintenta solo lo pendiente y marca lo que nunca llega', async () => {
  const sizes = [];
  const { accepted, unresolved } = await imputeRatings(
    items(3),
    async (batch) => {
      sizes.push(batch.length);
      return rate(batch.filter((item) => item.reviewId !== 'r2'));
    },
    noSleep
  );
  assert.deepEqual(sizes, [3, 1, 1, 1]);
  assert.equal(accepted.size, 2);
  assert.equal(unresolved.get('r2'), 'LLM_NO_VALID_RESULT');
});

test('lote fallido: 4 intentos y cortacircuito tras 3 lotes', async () => {
  let calls = 0;
  const { unresolved } = await imputeRatings(
    items(100),
    async () => {
      calls += 1;
      throw new Error('503');
    },
    noSleep
  );
  assert.equal(calls, 12);
  assert.equal(unresolved.get('r0'), 'LLM_BATCH_FAILED');
  assert.equal(unresolved.get('r99'), 'LLM_CIRCUIT_OPEN');
});

test('error de autenticación corta de inmediato', async () => {
  let calls = 0;
  const { unresolved } = await imputeRatings(
    items(60),
    async () => {
      calls += 1;
      throw new APICallError({ message: 'API key not valid', url: 'x', requestBodyValues: {}, statusCode: 400 });
    },
    noSleep
  );
  assert.equal(calls, 1);
  assert.equal(unresolved.size, 60);
  assert.equal(unresolved.get('r59'), 'LLM_CONFIG_ERROR');
});

test('sin clave no se llama a ningún generador', async () => {
  const { unresolved, stats } = await imputeRatings(items(2), null);
  assert.equal(unresolved.get('r1'), 'NO_API_KEY');
  assert.equal(stats.batches, 0);
});
