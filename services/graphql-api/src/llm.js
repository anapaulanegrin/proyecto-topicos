import { GraphQLError } from 'graphql';
import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { generateObject } from 'ai';
import { z } from 'zod';
import { config } from './config.js';
import { getCollection, getSystemStatus, toObjectId } from './db.js';
import { escapeRegex, mapMovieDetail, mapMovieSummary, mapReview } from './mappers.js';

function getGeminiModel() {
  if (!config.geminiApiKey) {
    throw new GraphQLError(
      'La funcionalidad LLM no está habilitada porque falta configurar GEMINI_API_KEY.',
      { extensions: { code: 'LLM_UNAVAILABLE' } }
    );
  }
  const google = createGoogleGenerativeAI({ apiKey: config.geminiApiKey });
  return google(config.geminiModel);
}

const translationSchema = z.object({
  plot: z.string().nullable(),
  fullplot: z.string().nullable(),
  reviews: z.array(
    z.object({
      id: z.string(),
      comment: z.string(),
    })
  ),
});

export async function translateMovieWithLlm(
  movieId,
  targetLang = 'es',
  reviewsPage = 1,
  reviewsLimit = 10
) {
  const model = getGeminiModel();
  const objId = toObjectId(movieId);
  if (!objId) {
    throw new GraphQLError('El movieId provisto no es un ObjectId válido.', {
      extensions: { code: 'BAD_USER_INPUT' },
    });
  }

  const { status } = await getSystemStatus();
  const moviesCol = getCollection(status === 'READY' ? 'movies_clean' : 'movies');
  const reviewsCol = getCollection(status === 'READY' ? 'reviews_clean' : 'reviews');

  const movieDoc = await moviesCol.findOne({ _id: objId });
  if (!movieDoc) {
    throw new GraphQLError('Película no encontrada.', {
      extensions: { code: 'NOT_FOUND' },
    });
  }

  const detail = mapMovieDetail(movieDoc);

  const safePage = Math.max(1, Math.trunc(Number(reviewsPage) || 1));
  const safeLimit = Math.max(1, Math.min(Math.trunc(Number(reviewsLimit) || 10), 50));
  const skip = (safePage - 1) * safeLimit;

  const reviewFilter =
    status === 'READY'
      ? { movie_id: objId }
      : { movie_id: objId, rating: { $in: [1, 2, 3, 4, 5, '1', '2', '3', '4', '5'] } };

  const reviewDocs = await reviewsCol
    .find(reviewFilter, { projection: { user_email: 0 } })
    .sort({ date: -1, _id: -1 })
    .skip(skip)
    .limit(safeLimit)
    .toArray();

  const reviews = reviewDocs.map(mapReview);

  const { object } = await generateObject({
    model,
    schema: translationSchema,
    prompt: [
      `Traduce al idioma "${targetLang}" la sinopsis y las reseñas de la película "${detail.title}".`,
      'Reglas estrictas:',
      '- Preserva el título original de la película y nombres propios de actores, directores y personajes.',
      '- Mantén exactamente el mismo id en cada reseña.',
      '- Si plot o fullplot es null, devuélvelo como null.',
      '',
      `Datos a traducir (JSON):`,
      JSON.stringify({
        originalTitle: detail.title,
        plot: detail.plot,
        fullplot: detail.fullplot,
        reviews: reviews.map((r) => ({ id: r.id, comment: r.comment })),
      }),
    ].join('\n'),
  });

  return {
    movieId: detail.id,
    originalTitle: detail.title,
    targetLang,
    plot: object.plot,
    fullplot: object.fullplot,
    reviews: object.reviews,
  };
}

const cinephileSchema = z.object({
  answer: z.string(),
  suggestedMovieIds: z.array(z.string()).max(6),
});

const STOPWORDS = new Set([
  'una', 'unos', 'unas', 'para', 'como', 'sobre', 'entre', 'desde', 'hasta', 'donde',
  'quien', 'cual', 'cuales', 'pelicula', 'peliculas', 'recomiendame', 'recomendame',
  'recomienda', 'quiero', 'ver', 'algo', 'similar', 'parecida', 'mejor', 'mejores',
  'anos', 'decada', 'con', 'sin', 'del', 'las', 'los', 'por', 'que', 'tienen', 'comun',
  'puedes', 'podrias', 'dame', 'busca', 'busco', 'alguna', 'algunas', 'tipo', 'estilo',
  'movie', 'movies', 'recommend', 'with', 'from', 'that', 'this', 'what', 'about',
]);

const SPANISH_GENRE_MAP = [
  { patterns: ['ciencia ficcion', 'sci fi', 'sci-fi', 'scifi'], genres: ['Sci-Fi'] },
  { patterns: ['accion', 'action'], genres: ['Action'] },
  { patterns: ['aventura', 'aventuras', 'adventure'], genres: ['Adventure'] },
  { patterns: ['animacion', 'animada', 'animadas', 'dibujos', 'animation'], genres: ['Animation'] },
  { patterns: ['biografia', 'biografica', 'biopic', 'biography'], genres: ['Biography'] },
  { patterns: ['comedia', 'graciosa', 'divertida', 'humor', 'comedy'], genres: ['Comedy'] },
  { patterns: ['crimen', 'policial', 'mafia', 'crime'], genres: ['Crime'] },
  { patterns: ['documental', 'documentales', 'documentary'], genres: ['Documentary'] },
  { patterns: ['drama', 'dramatica', 'dramaticas'], genres: ['Drama'] },
  { patterns: ['familiar', 'familia', 'ninos', 'infantil', 'family'], genres: ['Family'] },
  { patterns: ['fantasia', 'fantastica', 'magia', 'fantasy'], genres: ['Fantasy'] },
  { patterns: ['historia', 'historica', 'epica', 'history'], genres: ['History'] },
  { patterns: ['terror', 'miedo', 'horror', 'asuste'], genres: ['Horror'] },
  { patterns: ['musical', 'musica', 'music'], genres: ['Musical', 'Music'] },
  { patterns: ['misterio', 'mystery'], genres: ['Mystery'] },
  { patterns: ['suspenso', 'suspense', 'thriller', 'intriga'], genres: ['Thriller', 'Mystery'] },
  { patterns: ['romance', 'romantica', 'romanticas', 'amor'], genres: ['Romance'] },
  { patterns: ['deporte', 'deportes', 'sport'], genres: ['Sport'] },
  { patterns: ['guerra', 'belica', 'belicas', 'war'], genres: ['War'] },
  { patterns: ['western', 'oeste', 'vaqueros'], genres: ['Western'] },
];

const SPANISH_TOPIC_HINTS = {
  giro: 'twist',
  inesperado: 'twist',
  espacio: 'space',
  espacial: 'space',
  tiempo: 'time',
  futuro: 'future',
  suenos: 'dream',
  sueno: 'dream',
  robot: 'robot',
  robots: 'robot',
  alien: 'alien',
  aliens: 'alien',
  extraterrestre: 'alien',
  extraterrestres: 'alien',
  venganza: 'revenge',
  asesino: 'killer',
  detective: 'detective',
  prision: 'prison',
  carcel: 'prison',
  guerra: 'war',
  amor: 'love',
  familia: 'family',
  vampiro: 'vampire',
  zombi: 'zombie',
  zombis: 'zombie',
};

function normalizeText(text) {
  return String(text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function extractGenresFromMessage(normalizedMsg) {
  const matched = new Set();
  const consumedWords = new Set();

  for (const entry of SPANISH_GENRE_MAP) {
    for (const pattern of entry.patterns) {
      const rx = new RegExp(`\\b${escapeRegex(pattern)}\\b`, 'i');
      if (rx.test(normalizedMsg)) {
        for (const g of entry.genres) matched.add(g);
        for (const w of pattern.split(/[^a-z0-9]+/)) {
          if (w) consumedWords.add(w);
        }
      }
    }
  }

  return { genres: Array.from(matched), consumedWords };
}

function extractYearRange(normalizedMsg) {
  // Décadas explícitas: "años 90", "los 90", "90s", "1990s", "2000s"
  const fullDecadeMatch = normalizedMsg.match(/\b(19[2-9]0|20[0-2]0)s\b/);
  if (fullDecadeMatch) {
    const start = Number.parseInt(fullDecadeMatch[1], 10);
    return { start, end: start + 9 };
  }

  const shortDecadeMatch = normalizedMsg.match(/\b(?:anos|los|decada\s+del|decada\s+de\s+los)\s+([2-9]0)\b|\b([2-9]0)s\b/);
  if (shortDecadeMatch) {
    const dec = Number.parseInt(shortDecadeMatch[1] || shortDecadeMatch[2], 10);
    const start = 1900 + dec;
    return { start, end: start + 9 };
  }

  const wordDecades = [
    { rx: /\bnoventa\b/, start: 1990, end: 1999 },
    { rx: /\bochenta\b/, start: 1980, end: 1989 },
    { rx: /\bsetenta\b/, start: 1970, end: 1979 },
    { rx: /\bsesenta\b/, start: 1960, end: 1969 },
    { rx: /\bdos\s+mil\b/, start: 2000, end: 2009 },
  ];
  for (const wd of wordDecades) {
    if (wd.rx.test(normalizedMsg)) {
      return { start: wd.start, end: wd.end };
    }
  }

  const exactYearMatch = normalizedMsg.match(/\b(19\d{2}|20[0-2]\d)\b/);
  if (exactYearMatch) {
    const y = Number.parseInt(exactYearMatch[1], 10);
    return { start: y, end: y };
  }

  return null;
}

function extractKeywords(normalizedMsg, consumedWords) {
  const tokens = normalizedMsg
    .split(/[^a-z0-9]+/)
    .filter(
      (token) =>
        token.length >= 3 &&
        !STOPWORDS.has(token) &&
        !consumedWords.has(token) &&
        !/^(19|20)\d{2}s?$/.test(token)
    );

  const expanded = [];
  const seen = new Set();
  for (const token of tokens) {
    const translated = SPANISH_TOPIC_HINTS[token];
    const candidate = translated || token;
    if (!seen.has(candidate)) {
      seen.add(candidate);
      expanded.push(candidate);
    }
    if (expanded.length >= 6) break;
  }
  return expanded;
}

export async function askCinephileWithLlm(message, userId) {
  const trimmed = String(message || '').trim();
  if (!trimmed) {
    throw new GraphQLError('El mensaje no puede estar vacío.', {
      extensions: { code: 'BAD_USER_INPUT' },
    });
  }

  const model = getGeminiModel();
  const { status } = await getSystemStatus();
  const isReady = status === 'READY';
  const moviesCol = getCollection(isReady ? 'movies_clean' : 'movies');
  const reviewsCol = getCollection(isReady ? 'reviews_clean' : 'reviews');

  const normalizedMsg = normalizeText(trimmed);
  const { genres: detectedGenres, consumedWords } = extractGenresFromMessage(normalizedMsg);
  const yearRange = extractYearRange(normalizedMsg);
  const keywords = extractKeywords(normalizedMsg, consumedWords);

  // En Cold Start, imdb.votes puede ser string en registros corruptos (ordenando sobre los números en MongoDB)
  const numericVotesFilter = isReady ? {} : { 'imdb.votes': { $type: 'number' } };

  const candidateDocs = [];
  const seenIds = new Set();
  const appendUnique = (docs) => {
    for (const doc of docs) {
      const id = String(doc._id);
      if (!seenIds.has(id)) {
        seenIds.add(id);
        candidateDocs.push(doc);
      }
    }
  };

  const buildGenreFilter = (genres) =>
    isReady
      ? { genres: { $in: genres } }
      : { $or: genres.map((g) => ({ genres: { $regex: escapeRegex(g), $options: 'i' } })) };

  // 1) Búsqueda estructurada por género y/o década (prioritaria para consultas en español)
  if (detectedGenres.length > 0 || yearRange) {
    const structuredAnd = [];
    if (!isReady) structuredAnd.push(numericVotesFilter);
    if (detectedGenres.length > 0) structuredAnd.push(buildGenreFilter(detectedGenres));
    if (yearRange) {
      structuredAnd.push({ year: { $gte: yearRange.start, $lte: yearRange.end } });
    }

    const structuredFilter = structuredAnd.length === 1 ? structuredAnd[0] : { $and: structuredAnd };

    // Primero intentar combinar con keywords de tema/trama si existen
    if (keywords.length > 0) {
      const kwOr = keywords.map((kw) => {
        const rx = new RegExp(escapeRegex(kw), 'i');
        return { $or: [{ title: rx }, { plot: rx }, { directors: rx }, { cast: rx }] };
      });
      const refinedDocs = await moviesCol
        .find({ $and: [structuredFilter, { $or: kwOr }] })
        .sort({ 'imdb.votes': -1 })
        .limit(12)
        .toArray();
      appendUnique(refinedDocs);
    }

    const broadStructuredDocs = await moviesCol
      .find(structuredFilter)
      .sort({ 'imdb.votes': -1 })
      .limit(16)
      .toArray();
    appendUnique(broadStructuredDocs);
  }

  // 2) Búsqueda por palabras clave / títulos / directores / actores (ej. "Inception e Interstellar")
  if (keywords.length > 0 && candidateDocs.length < 18) {
    const titleMatches = await moviesCol
      .find({
        ...numericVotesFilter,
        $or: keywords.map((kw) => ({ title: new RegExp(escapeRegex(kw), 'i') })),
      })
      .sort({ 'imdb.votes': -1 })
      .limit(10)
      .toArray();
    appendUnique(titleMatches);

    if (candidateDocs.length < 18) {
      const regexConditions = keywords.map((kw) => {
        const rx = new RegExp(escapeRegex(kw), 'i');
        return {
          $or: [
            { title: rx },
            { genres: rx },
            { plot: rx },
            { directors: rx },
            { cast: rx },
          ],
        };
      });

      const kwDocs = await moviesCol
        .find({ ...numericVotesFilter, $or: regexConditions })
        .sort({ 'imdb.votes': -1 })
        .limit(15)
        .toArray();
      appendUnique(kwDocs);
    }
  }

  // 3) Fallback seguro a películas populares reales del catálogo si faltan candidatos
  if (candidateDocs.length < 8) {
    const fallbackDocs = await moviesCol
      .find(numericVotesFilter)
      .sort({ 'imdb.votes': -1 })
      .limit(15)
      .toArray();
    appendUnique(fallbackDocs);
  }

  let userContext = '';
  if (userId) {
    const recentReviews = await reviewsCol
      .find({ user_id: userId }, { projection: { user_email: 0 } })
      .sort({ date: -1 })
      .limit(5)
      .toArray();

    if (recentReviews.length > 0) {
      userContext = `Historial reciente del usuario ${userId}: ${JSON.stringify(
        recentReviews.map((r) => ({
          movieId: String(r.movie_id),
          rating: r.rating,
          comment: r.comment,
        }))
      )}`;
    }
  }

  const catalogContext = candidateDocs.slice(0, 20).map((doc) => {
    const m = mapMovieDetail(doc);
    return {
      id: m.id,
      title: m.title,
      year: m.year,
      genres: m.genres,
      directors: m.directors.slice(0, 2),
      imdbRating: m.imdb?.rating ?? null,
      plot: m.plot,
    };
  });

  const { object } = await generateObject({
    model,
    schema: cinephileSchema,
    prompt: [
      'Eres el asistente cinéfilo experto de DCIC-Flix26. Responde siempre en español de forma clara, apasionada y concisa.',
      'Basa tus recomendaciones estrictamente en las películas provistas en el catálogo de contexto y justifica brevemente cada sugerencia.',
      'Devuelve en suggestedMovieIds únicamente los IDs exactos (campo `id`) de las películas del contexto que recomiendes o menciones.',
      '',
      userContext,
      `Catálogo disponible (contexto): ${JSON.stringify(catalogContext)}`,
      '',
      `Consulta del usuario: "${trimmed}"`,
    ]
      .filter(Boolean)
      .join('\n'),
  });

  const validMap = new Map(candidateDocs.map((doc) => [String(doc._id), mapMovieSummary(doc)]));
  const suggestedMovies = (object.suggestedMovieIds || [])
    .map((id) => validMap.get(String(id)))
    .filter(Boolean);

  return {
    answer: object.answer,
    suggestedMovies,
  };
}
