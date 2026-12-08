import { createAudit } from './audit.js';
import { applyImputation, imputeRatings } from './llm.js';
import { deduplicateMovies, normalizeMovie } from './rules/movies.js';
import { cleanReviews, communityStatsByMovie } from './rules/reviews.js';

const log = (message) => console.log(`[curation-agent] ${message}`);

function toLlmItems(pending, movies) {
  const moviesById = new Map(movies.map((movie) => [String(movie._id), movie]));
  return pending.map((review) => {
    const movie = moviesById.get(String(review.movie_id));
    return {
      reviewId: String(review._id),
      comment: review.comment,
      movieTitle: movie.title,
      genres: movie.genres,
    };
  });
}

// Reglas R1-R8 e imputación en memoria, sin acceso a datos
export async function curate(rawMovies, rawReviews, generateBatch, llmInfo, options = {}) {
  const onProgress = options.onProgress ?? null;
  const audit = createAudit();

  const normalized = rawMovies.map((movie) => normalizeMovie(movie, audit));
  const { movies, idMap } = deduplicateMovies(normalized, audit);
  log(`R1-R4: ${rawMovies.length} películas -> ${movies.length} (${audit.metrics.moviesDeduplicated} duplicadas)`);

  const { rated, pending } = cleanReviews(rawReviews, idMap, audit);
  const { spamReviewsPurged, orphanReviewsRemoved, duplicateVotesResolved } = audit.metrics;
  log(
    `R5-R8: ${spamReviewsPurged} spam, ${orphanReviewsRemoved} huérfanas, ` +
      `${duplicateVotesResolved} votos repetidos, ${audit.extra.ratingsCastFromString} ratings convertidos`
  );

  log(`Reseñas sin rating válido: ${pending.length}`);
  if (onProgress) {
    await onProgress(10, 'Completando reseñas sin calificación con IA...');
  }
  const imputation = await imputeRatings(toLlmItems(pending, movies), generateBatch, {
    log,
    onProgress: onProgress
      ? async ({ completed, total }) => {
          const pct = total > 0 ? 10 + Math.round((completed / total) * 80) : 90;
          await onProgress(pct, 'Completando reseñas sin calificación con IA...');
        }
      : null,
  });
  const reviews = [...rated, ...applyImputation(pending, imputation, audit)];
  audit.extra.anonymousReviews = reviews.filter((review) => !review.user_id).length;

  const stats = communityStatsByMovie(reviews);
  const moviesWithStats = movies.map((movie) => ({
    ...movie,
    communityStats: stats.get(String(movie._id)) ?? { avgRating: null, reviewCount: 0 },
  }));

  return {
    movies: moviesWithStats,
    reviews,
    auditEntries: audit.entries,
    summary: {
      moviesInitial: rawMovies.length,
      moviesFinal: moviesWithStats.length,
      reviewsInitial: rawReviews.length,
      reviewsFinal: reviews.length,
      metrics: audit.metrics,
      extra: { ...audit.extra, llm: { ...llmInfo, ...imputation.stats } },
    },
  };
}
