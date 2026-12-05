import { parseDate } from './normalize.js';

// Textos repetidos más de 50 veces en el dataset que no expresan una opinión (ver design.md, R5)
const SPAM_COMMENTS = new Set([
  '...',
  'n/a',
  '???',
  '1234',
  'none',
  'ok',
  'no comment',
  'idk',
  'asdf',
  'movie',
  'asdfghjkl',
  'test',
]);

export function isSpam(comment) {
  const text = typeof comment === 'string' ? comment.trim().toLowerCase() : '';
  return text === '' || SPAM_COMMENTS.has(text);
}

function purgeSpam(reviews, audit) {
  return reviews.filter((review) => {
    if (!isSpam(review.comment)) return true;
    audit.metrics.spamReviewsPurged += 1;
    audit.record('REVIEW', review._id, 'SPAM_REVIEW',
      { comment: review.comment, rating: review.rating }, null,
      'Comentario vacío o texto basura sin opinión.');
    return false;
  });
}

const DATE_NOTES = {
  epoch: 'Fecha en epoch (milisegundos) convertida.',
  iso: 'Fecha ISO en texto convertida.',
  slash: 'Fecha en texto convertida.',
  ambiguous: 'Fecha ambigua entre dd/mm y mm/dd: se interpreta como dd/mm.',
  invalid: 'Fecha no parseable: queda en null.',
};

function normalizeDate(review, audit) {
  if (review.date === undefined || review.date === null) return { ...review, date: null };
  const { date, kind } = parseDate(review.date);
  if (kind === 'date') return { ...review, date };

  audit.metrics.datesNormalized += 1;
  if (kind === 'ambiguous') audit.extra.datesAmbiguous += 1;
  if (kind === 'invalid') audit.extra.datesUnparseable += 1;
  audit.record('REVIEW', review._id, 'DATE', { date: review.date }, { date }, DATE_NOTES[kind]);
  return { ...review, date };
}

function remapMovies(reviews, idMap, audit) {
  const kept = [];
  for (const review of reviews) {
    const canonicalId = idMap.get(String(review.movie_id));
    if (!canonicalId) {
      audit.metrics.orphanReviewsRemoved += 1;
      audit.record('REVIEW', review._id, 'ORPHAN_REVIEW', { movie_id: String(review.movie_id) }, null,
        'La película referenciada no existe en el catálogo.');
      continue;
    }
    if (String(canonicalId) !== String(review.movie_id)) audit.extra.reviewsRemapped += 1;
    kept.push({ ...review, movie_id: canonicalId });
  }
  return kept;
}

// Identificador con el que el dataset marca usuarios anónimos, fuera del rango usr_0001..usr_2000
const ANONYMOUS_USER_ID = 'usr_0000';

function anonymizeUsers(reviews, audit) {
  return reviews.map((review) => {
    if (review.user_id !== ANONYMOUS_USER_ID) return review;
    audit.extra.usersAnonymized += 1;
    audit.record('REVIEW', review._id, 'USER_ANONYMIZED', { user_id: review.user_id }, { user_id: '' },
      'Usuario anónimo: se vacía user_id para no tratarlo como un usuario real.');
    return { ...review, user_id: '' };
  });
}

function isNewer(candidate, current) {
  const candidateTime = candidate.date?.getTime() ?? -Infinity;
  const currentTime = current.date?.getTime() ?? -Infinity;
  if (candidateTime !== currentTime) return candidateTime > currentTime;
  return String(candidate._id) > String(current._id);
}

const voteKey = (review) => `${review.user_id}\u0000${review.movie_id}`;

function resolveDuplicateVotes(reviews, audit) {
  const best = new Map();
  for (const review of reviews) {
    if (!review.user_id) continue;
    const current = best.get(voteKey(review));
    if (!current || isNewer(review, current)) best.set(voteKey(review), review);
  }

  return reviews.filter((review) => {
    if (!review.user_id) return true;
    const winner = best.get(voteKey(review));
    if (winner === review) return true;
    audit.metrics.duplicateVotesResolved += 1;
    audit.record('REVIEW', review._id, 'DUPLICATE_VOTE',
      { user_id: review.user_id, movie_id: String(review.movie_id), date: review.date },
      { keptReviewId: String(winner._id) },
      'Voto repetido del mismo usuario sobre la misma película: se conserva el más reciente.');
    return false;
  });
}

const isValidRating = (rating) => Number.isInteger(rating) && rating >= 1 && rating <= 5;

function toCleanReview(review) {
  return {
    _id: review._id,
    movie_id: review.movie_id,
    user_id: review.user_id ?? '',
    user_name: review.user_name ?? '',
    user_email: review.user_email ?? '',
    rating: review.rating,
    comment: review.comment.trim(),
    date: review.date,
    source: 'SEED',
  };
}

// R5 a R8 y conversión de ratings en texto. Las reseñas de `pending` necesitan imputación.
export function cleanReviews(rawReviews, idMap, audit) {
  const withoutSpam = purgeSpam(rawReviews, audit);
  const dated = withoutSpam.map((review) => normalizeDate(review, audit));
  const referenced = remapMovies(dated, idMap, audit);
  const unique = resolveDuplicateVotes(anonymizeUsers(referenced, audit), audit);

  const rated = [];
  const pending = [];
  for (const review of unique.map(toCleanReview)) {
    if (isValidRating(review.rating)) {
      rated.push(review);
    } else if (typeof review.rating === 'string' && /^\s*[1-5]\s*$/.test(review.rating)) {
      const rating = Number(review.rating);
      audit.extra.ratingsCastFromString += 1;
      audit.record('REVIEW', review._id, 'RATING_CAST', { rating: review.rating }, { rating },
        'Calificación en texto convertida a entero.');
      rated.push({ ...review, rating });
    } else {
      pending.push(review);
    }
  }
  return { rated, pending };
}

export function communityStatsByMovie(reviews) {
  const totals = new Map();
  for (const { movie_id: movieId, rating } of reviews) {
    const key = String(movieId);
    const total = totals.get(key) ?? { sum: 0, count: 0 };
    totals.set(key, { sum: total.sum + rating, count: total.count + 1 });
  }
  return new Map(
    [...totals].map(([key, { sum, count }]) => [
      key,
      { avgRating: Number((sum / count).toFixed(2)), reviewCount: count },
    ])
  );
}
