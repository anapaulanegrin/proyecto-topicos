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

function extractMovieIds(payload) {
  if (!payload) return [];
  const list = Array.isArray(payload)
    ? payload
    : payload.movie_ids || payload.movieIds || payload.recommendations || payload.items || [];

  return list
    .map((entry) => {
      if (typeof entry === 'string') return entry;
      if (entry && typeof entry === 'object') {
        return entry.movie_id || entry.movieId || entry.id || entry._id || null;
      }
      return null;
    })
    .filter(Boolean)
    .map(String);
}

export async function getUserRecommendationIds(userId, limit = 12) {
  try {
    const safeLimit = Math.max(1, Math.min(Number(limit) || 12, 50));
    const url = `${config.recommenderUrl}/recommendations/user/${encodeURIComponent(
      userId
    )}?limit=${safeLimit}`;
    const data = await fetchJson(url);
    return extractMovieIds(data);
  } catch (error) {
    console.warn(`[graphql-api] Fallback en recommendedMovies(${userId}): ${error.message}`);
    return [];
  }
}

export async function getSimilarMovieIds(movieId, limit = 10) {
  try {
    const safeLimit = Math.max(1, Math.min(Number(limit) || 10, 50));
    const url = `${config.recommenderUrl}/recommendations/similar/${encodeURIComponent(
      movieId
    )}?limit=${safeLimit}`;
    const data = await fetchJson(url);
    return extractMovieIds(data);
  } catch (error) {
    console.warn(`[graphql-api] Fallback en similarMovies(${movieId}): ${error.message}`);
    return [];
  }
}
