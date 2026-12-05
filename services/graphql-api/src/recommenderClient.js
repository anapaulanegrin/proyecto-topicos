import { config } from './config.js';

const REQUEST_TIMEOUT_MS = 2500;

async function fetchJson(url) {
  const response = await fetch(url, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });

  if (!response.ok) {
    throw new Error(`Recommender respondió HTTP ${response.status}`);
  }

  return response.json();
}

const MAX_LIMIT = 30;

// Contrato único del recomendador: { movie_ids: string[], strategy: "svd" | "baseline" | "content" }
async function fetchMovieIds(path, limit, fallbackLimit) {
  const safeLimit = Math.max(1, Math.min(Number(limit) || fallbackLimit, MAX_LIMIT));
  const { movie_ids: movieIds } = await fetchJson(`${config.recommenderUrl}${path}?limit=${safeLimit}`);
  return movieIds;
}

export async function getUserRecommendationIds(userId, limit = 12) {
  try {
    return await fetchMovieIds(`/recommendations/user/${encodeURIComponent(userId)}`, limit, 12);
  } catch (error) {
    console.warn(`[graphql-api] Fallback en recommendedMovies(${userId}): ${error.message}`);
    return [];
  }
}

export async function getSimilarMovieIds(movieId, limit = 10) {
  try {
    return await fetchMovieIds(`/recommendations/similar/${encodeURIComponent(movieId)}`, limit, 10);
  } catch (error) {
    console.warn(`[graphql-api] Fallback en similarMovies(${movieId}): ${error.message}`);
    return [];
  }
}
