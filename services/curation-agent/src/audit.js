export const AUDIT_CATEGORIES = [
  'MOVIE_DEDUP',
  'YEAR_RUNTIME',
  'GENRES',
  'IMDB_TITLE',
  'SPAM_REVIEW',
  'DATE',
  'ORPHAN_REVIEW',
  'USER_ANONYMIZED',
  'DUPLICATE_VOTE',
  'RATING_CAST',
  'RATING_LLM',
  'RATING_UNRESOLVED',
];

// Mismas claves que EMPTY_AUDIT_METRICS en graphql-api
export const METRIC_KEYS = [
  'moviesDeduplicated',
  'yearsNormalized',
  'runtimesFixed',
  'genresNormalized',
  'imdbRatingsFixed',
  'titlesTrimmed',
  'spamReviewsPurged',
  'datesNormalized',
  'orphanReviewsRemoved',
  'duplicateVotesResolved',
  'ratingsImputedByLlm',
];

const EXTRA_COUNTERS = [
  'imdbVotesNormalized',
  'movieLastUpdatedConverted',
  'reviewsRemapped',
  'datesAmbiguous',
  'datesUnparseable',
  'usersAnonymized',
  'anonymousReviews',
  'ratingsCastFromString',
  'ratingsUnresolved',
];

const zeroed = (keys) => Object.fromEntries(keys.map((key) => [key, 0]));

export function createAudit() {
  const entries = [];
  return {
    metrics: zeroed(METRIC_KEYS),
    extra: { ...zeroed(EXTRA_COUNTERS), ratingsUnresolvedByReason: {} },
    entries,
    record(entityType, id, category, before, after, justification) {
      entries.push({ entityType, entityId: String(id), category, before, after, justification });
    },
  };
}
