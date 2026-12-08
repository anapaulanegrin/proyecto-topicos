import crypto from 'node:crypto';
import { GraphQLError } from 'graphql';
import { getCollection, getSystemStatus, toObjectId } from './db.js';
import { publishInteraction } from './rabbitmq.js';
import { getSimilarMovieIds, getUserRecommendationIds } from './recommenderClient.js';
import { askCinephileWithLlm, translateMovieWithLlm } from './llm.js';
import {
  escapeRegex,
  mapMovieDetail,
  mapMovieSummary,
  mapReview,
  parseStringArray,
  serializeMixed,
} from './mappers.js';

const EMPTY_AUDIT_METRICS = {
  moviesDeduplicated: 0,
  yearsNormalized: 0,
  runtimesFixed: 0,
  genresNormalized: 0,
  imdbRatingsFixed: 0,
  imdbVotesNormalized: 0,
  titlesTrimmed: 0,
  spamReviewsPurged: 0,
  datesNormalized: 0,
  orphanReviewsRemoved: 0,
  duplicateVotesResolved: 0,
  ratingsCastFromString: 0,
  usersAnonymized: 0,
  ratingsImputedByLlm: 0,
  ratingsUnresolved: 0,
};

// Caché corta en memoria para evitar agregaciones repetidas sobre 61k reviews en el selector de usuarios y géneros
const CACHE_TTL_MS = 30_000;
let usersCache = { key: null, expiresAt: 0, data: [] };
let genresCache = { key: null, expiresAt: 0, data: [] };

async function getCachedUsers(reviewsCollectionName) {
  const now = Date.now();
  if (usersCache.key === reviewsCollectionName && usersCache.expiresAt > now) {
    return usersCache.data;
  }

  const docs = await getCollection(reviewsCollectionName)
    .aggregate([
      { $match: { user_id: { $type: 'string', $nin: ['', 'usr_0000'] } } },
      {
        $group: {
          _id: '$user_id',
          userName: { $first: '$user_name' },
        },
      },
      {
        $project: {
          _id: 0,
          userId: '$_id',
          userName: { $ifNull: ['$userName', '$_id'] },
        },
      },
      { $sort: { userId: 1 } },
    ])
    .toArray();

  usersCache = {
    key: reviewsCollectionName,
    expiresAt: now + CACHE_TTL_MS,
    data: docs,
  };
  return docs;
}

async function getCachedGenres(moviesCollectionName) {
  const now = Date.now();
  if (genresCache.key === moviesCollectionName && genresCache.expiresAt > now) {
    return genresCache.data;
  }

  const rawDistinct = await getCollection(moviesCollectionName).distinct('genres');
  const uniqueSet = new Set();
  for (const item of rawDistinct) {
    for (const g of parseStringArray(item)) {
      uniqueSet.add(g);
    }
  }
  const sorted = Array.from(uniqueSet).sort((a, b) => a.localeCompare(b));
  genresCache = {
    key: moviesCollectionName,
    expiresAt: now + CACHE_TTL_MS,
    data: sorted,
  };
  return sorted;
}

async function resolveMoviesByOrderedIds(movieIds, collectionName) {
  if (!movieIds || movieIds.length === 0) return [];
  const objectIds = movieIds.map(toObjectId).filter(Boolean);
  if (objectIds.length === 0) return [];

  const docs = await getCollection(collectionName)
    .find({ _id: { $in: objectIds } })
    .toArray();

  const byId = new Map(docs.map((doc) => [String(doc._id), mapMovieSummary(doc)]));
  return movieIds.map((id) => byId.get(String(id))).filter(Boolean);
}

export const resolvers = {
  Query: {
    async systemStatus() {
      return getSystemStatus();
    },

    async users(_, { search, limit = 50 }) {
      const { status } = await getSystemStatus();
      const reviewsColName = status === 'READY' ? 'reviews_clean' : 'reviews';
      const allUsers = await getCachedUsers(reviewsColName);
      const safeLimit = Math.max(1, Math.min(Number(limit) || 50, 200));

      if (!search || !search.trim()) {
        return allUsers.slice(0, safeLimit);
      }

      const term = search.trim().toLowerCase();
      return allUsers
        .filter(
          (u) =>
            u.userId.toLowerCase().includes(term) || u.userName.toLowerCase().includes(term)
        )
        .slice(0, safeLimit);
    },

    async genres() {
      const { status } = await getSystemStatus();
      const moviesColName = status === 'READY' ? 'movies_clean' : 'movies';
      return getCachedGenres(moviesColName);
    },

    async movies(_, { search, genre, sortBy = 'POPULARITY', page = 1, limit = 20 }) {
      const { status } = await getSystemStatus();
      const isReady = status === 'READY';
      const moviesCol = getCollection(isReady ? 'movies_clean' : 'movies');

      const safePage = Math.max(1, Math.trunc(Number(page) || 1));
      const safeLimit = Math.max(1, Math.min(Math.trunc(Number(limit) || 20), 100));
      const skip = (safePage - 1) * safeLimit;

      const filter = {};
      if (search && search.trim()) {
        filter.title = { $regex: escapeRegex(search.trim()), $options: 'i' };
      }
      if (genre && genre.trim()) {
        const cleanGenre = genre.trim();
        if (isReady) {
          filter.genres = cleanGenre;
        } else {
          filter.genres = { $regex: escapeRegex(cleanGenre), $options: 'i' };
        }
      }

      const readySortMap = {
        POPULARITY: { 'imdb.votes': -1, _id: 1 },
        RATING: { 'imdb.rating': -1, 'imdb.votes': -1, _id: 1 },
        YEAR_DESC: { year: -1, 'imdb.votes': -1, _id: 1 },
        TITLE_ASC: { title: 1, _id: 1 },
      };
      const readySort = readySortMap[sortBy] || readySortMap.POPULARITY;

      const coldStartSortMap = {
        POPULARITY: { _sortVotes: -1, _id: 1 },
        RATING: { _sortRating: -1, _sortVotes: -1, _id: 1 },
        YEAR_DESC: { _sortYear: -1, _sortVotes: -1, _id: 1 },
        TITLE_ASC: { title: 1, _id: 1 },
      };
      const coldStartSort = coldStartSortMap[sortBy] || coldStartSortMap.POPULARITY;

      const fetchDocs = isReady
        ? moviesCol.find(filter).sort(readySort).skip(skip).limit(safeLimit).toArray()
        : moviesCol
            .aggregate([
              { $match: filter },
              // En Cold Start ordena solo valores numéricos dentro de rango válido.
              {
                $addFields: {
                  _sortVotes: {
                    $cond: [
                      { $and: [{ $isNumber: '$imdb.votes' }, { $gte: ['$imdb.votes', 0] }] },
                      '$imdb.votes',
                      -1,
                    ],
                  },
                  _sortRating: {
                    $cond: [
                      {
                        $and: [
                          { $isNumber: '$imdb.rating' },
                          { $gte: ['$imdb.rating', 0] },
                          { $lte: ['$imdb.rating', 10] },
                        ],
                      },
                      '$imdb.rating',
                      -1,
                    ],
                  },
                  _sortYear: {
                    $cond: [
                      {
                        $and: [
                          { $isNumber: '$year' },
                          { $gte: ['$year', 1850] },
                          { $lte: ['$year', 2035] },
                        ],
                      },
                      '$year',
                      -1,
                    ],
                  },
                },
              },
              { $sort: coldStartSort },
              { $skip: skip },
              { $limit: safeLimit },
              { $project: { _sortVotes: 0, _sortRating: 0, _sortYear: 0 } },
            ])
            .toArray();

      const [docs, total] = await Promise.all([fetchDocs, moviesCol.countDocuments(filter)]);

      return {
        items: docs.map(mapMovieSummary),
        total,
        page: safePage,
        limit: safeLimit,
        totalPages: Math.max(1, Math.ceil(total / safeLimit)),
      };
    },

    async movie(_, { id }) {
      const objId = toObjectId(id);
      if (!objId) return null;

      const { status } = await getSystemStatus();
      const moviesCol = getCollection(status === 'READY' ? 'movies_clean' : 'movies');
      const doc = await moviesCol.findOne({ _id: objId });
      if (!doc) return null;

      return mapMovieDetail(doc);
    },

    async recommendedMovies(_, { userId, limit = 12 }) {
      const { status } = await getSystemStatus();
      if (status !== 'READY') {
        return [];
      }
      const ids = await getUserRecommendationIds(userId, limit);
      return resolveMoviesByOrderedIds(ids, 'movies_clean');
    },

    async userReviews(_, { userId, page = 1, limit = 15 }) {
      const cleanUserId = String(userId || '').trim();
      const safePage = Math.max(1, Math.trunc(Number(page) || 1));
      const safeLimit = Math.max(1, Math.min(Math.trunc(Number(limit) || 15), 50));
      if (!cleanUserId) {
        return { items: [], total: 0, page: safePage, limit: safeLimit, totalPages: 1 };
      }

      const { status } = await getSystemStatus();
      const isReady = status === 'READY';
      const reviewsCol = getCollection(isReady ? 'reviews_clean' : 'reviews');
      const moviesCol = getCollection(isReady ? 'movies_clean' : 'movies');
      const skip = (safePage - 1) * safeLimit;

      const filter = isReady
        ? { user_id: cleanUserId }
        : {
            user_id: cleanUserId,
            rating: { $in: [1, 2, 3, 4, 5, '1', '2', '3', '4', '5'] },
          };

      const [docs, total] = await Promise.all([
        reviewsCol
          .find(filter, { projection: { user_email: 0 } })
          .sort({ date: -1, _id: -1 })
          .skip(skip)
          .limit(safeLimit)
          .toArray(),
        reviewsCol.countDocuments(filter),
      ]);

      const movieObjectIds = Array.from(
        new Set(docs.map((d) => String(d.movie_id)).filter(Boolean))
      )
        .map(toObjectId)
        .filter(Boolean);

      const movieDocs =
        movieObjectIds.length > 0
          ? await moviesCol
              .find(
                { _id: { $in: movieObjectIds } },
                { projection: { title: 1, year: 1, poster: 1, imdb: 1 } }
              )
              .toArray()
          : [];
      const movieMap = new Map(movieDocs.map((m) => [String(m._id), mapMovieSummary(m)]));

      const items = docs.map((doc) => {
        const rev = mapReview(doc);
        const movieIdStr = String(doc.movie_id);
        const movie = movieMap.get(movieIdStr);
        return {
          id: rev.id,
          movieId: movieIdStr,
          movieTitle: movie?.title || 'Película sin título',
          movieYear: movie?.year ?? null,
          moviePoster: movie?.poster ?? null,
          movieImdbId: movie?.imdb?.id ?? null,
          rating: rev.rating,
          comment: rev.comment,
          date: rev.date,
          source: rev.source,
        };
      });

      return {
        items,
        total,
        page: safePage,
        limit: safeLimit,
        totalPages: Math.max(1, Math.ceil(total / safeLimit)),
      };
    },

    async auditSummary() {
      const doc = await getCollection('audit_logs').findOne({ _id: 'summary' });
      if (!doc) {
        return {
          moviesInitial: 0,
          moviesFinal: 0,
          reviewsInitial: 0,
          reviewsFinal: 0,
          metrics: EMPTY_AUDIT_METRICS,
          completedAt: null,
        };
      }

      const extra = doc.extra || {};

      return {
        moviesInitial: Number(doc.moviesInitial) || 0,
        moviesFinal: Number(doc.moviesFinal) || 0,
        reviewsInitial: Number(doc.reviewsInitial) || 0,
        reviewsFinal: Number(doc.reviewsFinal) || 0,
        metrics: {
          ...EMPTY_AUDIT_METRICS,
          ...(doc.metrics || {}),
          imdbVotesNormalized:
            Number(extra.imdbVotesNormalized ?? doc.metrics?.imdbVotesNormalized) || 0,
          ratingsCastFromString:
            Number(extra.ratingsCastFromString ?? doc.metrics?.ratingsCastFromString) || 0,
          usersAnonymized: Number(extra.usersAnonymized ?? doc.metrics?.usersAnonymized) || 0,
          ratingsUnresolved:
            Number(extra.ratingsUnresolved ?? doc.metrics?.ratingsUnresolved) || 0,
        },
        completedAt: doc.completedAt
          ? doc.completedAt instanceof Date
            ? doc.completedAt.toISOString()
            : String(doc.completedAt)
          : null,
      };
    },

    async auditDetails(_, { category, page = 1, limit = 25 }) {
      const safePage = Math.max(1, Math.trunc(Number(page) || 1));
      const safeLimit = Math.max(1, Math.min(Math.trunc(Number(limit) || 25), 100));
      const skip = (safePage - 1) * safeLimit;

      const filter = {};
      if (category && category.trim()) {
        filter.category = category.trim();
      }

      const detailsCol = getCollection('audit_details');
      const [docs, total] = await Promise.all([
        detailsCol.find(filter).sort({ _id: -1 }).skip(skip).limit(safeLimit).toArray(),
        detailsCol.countDocuments(filter),
      ]);

      return {
        items: docs.map((d) => ({
          id: String(d._id),
          entityType: String(d.entityType || 'MOVIE'),
          entityId: String(d.entityId || ''),
          category: String(d.category || 'GENERAL'),
          before: serializeMixed(d.before),
          after: serializeMixed(d.after),
          justification: d.justification ? String(d.justification) : null,
        })),
        total,
        page: safePage,
        limit: safeLimit,
        totalPages: Math.max(1, Math.ceil(total / safeLimit)),
      };
    },

    async translateMovie(
      _,
      { movieId, targetLang = 'es', reviewsPage = 1, reviewsLimit = 10, prioritizeUserId }
    ) {
      return translateMovieWithLlm(movieId, targetLang, reviewsPage, reviewsLimit, prioritizeUserId);
    },
  },

  Mutation: {
    async submitReview(_, { userId, userName, movieId, rating, comment }) {
      const { status } = await getSystemStatus();
      if (status !== 'READY') {
        throw new GraphQLError(
          'La emisión de nuevas valoraciones está pausada mientras se cura el catálogo.',
          { extensions: { code: 'SYSTEM_NOT_READY', status } }
        );
      }

      if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
        throw new GraphQLError('La calificación (rating) debe ser un entero entre 1 y 5.', {
          extensions: { code: 'BAD_USER_INPUT' },
        });
      }

      const cleanComment = String(comment || '').trim();
      if (!cleanComment) {
        throw new GraphQLError('El comentario de la reseña no puede estar vacío.', {
          extensions: { code: 'BAD_USER_INPUT' },
        });
      }

      const cleanUserId = String(userId || '').trim();
      const cleanUserName = String(userName || '').trim();
      if (!cleanUserId || !cleanUserName || cleanUserId === 'usr_0000') {
        throw new GraphQLError('Debe seleccionar un usuario válido para publicar una reseña.', {
          extensions: { code: 'BAD_USER_INPUT' },
        });
      }

      if (!toObjectId(movieId)) {
        throw new GraphQLError('movieId no es un identificador válido.', {
          extensions: { code: 'BAD_USER_INPUT' },
        });
      }

      const eventId = crypto.randomUUID();
      const payload = {
        eventId,
        userId: cleanUserId,
        userName: cleanUserName,
        movieId: String(movieId),
        rating,
        comment: cleanComment,
        date: new Date().toISOString(),
      };

      // Regla crítica: submitReview NUNCA escribe en MongoDB; publica exclusivamente en RabbitMQ.
      await publishInteraction(payload);

      return {
        accepted: true,
        eventId,
        message: 'Interacción aceptada y encolada en user.interactions para procesamiento asincrónico.',
      };
    },

    async askCinephile(_, { message, userId, history }) {
      return askCinephileWithLlm(message, userId, history);
    },
  },

  MovieDetail: {
    async reviews(parent, { page = 1, limit = 10, prioritizeUserId }) {
      const objId = toObjectId(parent.id);
      if (!objId) {
        return { items: [], total: 0, page: 1, limit, totalPages: 1 };
      }

      const { status } = await getSystemStatus();
      const isReady = status === 'READY';
      const reviewsCol = getCollection(isReady ? 'reviews_clean' : 'reviews');

      const safePage = Math.max(1, Math.trunc(Number(page) || 1));
      const safeLimit = Math.max(1, Math.min(Math.trunc(Number(limit) || 10), 50));
      const skip = (safePage - 1) * safeLimit;
      const cleanPriorityUser =
        typeof prioritizeUserId === 'string' ? prioritizeUserId.trim() : '';

      const filter = isReady
        ? { movie_id: objId }
        : {
            movie_id: objId,
            rating: { $in: [1, 2, 3, 4, 5, '1', '2', '3', '4', '5'] },
          };

      const docsPromise = cleanPriorityUser
        ? reviewsCol
            .aggregate([
              { $match: filter },
              {
                $addFields: {
                  isOwnReview: { $cond: [{ $eq: ['$user_id', cleanPriorityUser] }, 1, 0] },
                },
              },
              { $sort: { isOwnReview: -1, date: -1, _id: -1 } },
              { $skip: skip },
              { $limit: safeLimit },
              { $project: { user_email: 0, isOwnReview: 0 } },
            ])
            .toArray()
        : reviewsCol
            .find(filter, { projection: { user_email: 0 } })
            .sort({ date: -1, _id: -1 })
            .skip(skip)
            .limit(safeLimit)
            .toArray();

      const [docs, total] = await Promise.all([docsPromise, reviewsCol.countDocuments(filter)]);

      return {
        items: docs.map(mapReview),
        total,
        page: safePage,
        limit: safeLimit,
        totalPages: Math.max(1, Math.ceil(total / safeLimit)),
      };
    },

    async similarMovies(parent, { limit = 10 }) {
      const { status } = await getSystemStatus();
      if (status !== 'READY') {
        return [];
      }
      const ids = await getSimilarMovieIds(parent.id, limit);
      return resolveMoviesByOrderedIds(ids, 'movies_clean');
    },
  },
};
