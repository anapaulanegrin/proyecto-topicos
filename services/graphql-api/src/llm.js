import { GraphQLError } from 'graphql';
import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { generateObject } from 'ai';
import { z } from 'zod';
import { config } from './config.js';
import { getCollection, getSystemStatus, toObjectId } from './db.js';
import { escapeRegex, mapMovieDetail, mapMovieSummary, mapReview } from './mappers.js';
import { getSimilarMovieIds } from './recommenderClient.js';

const LLM_TIMEOUT_MS = 45_000;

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

async function generateStructured(options, contextLabel) {
  try {
    const { object } = await generateObject({
      ...options,
      abortSignal: AbortSignal.timeout(LLM_TIMEOUT_MS),
    });
    return object;
  } catch (error) {
    if (error instanceof GraphQLError) throw error;
    const isTimeout = error?.name === 'TimeoutError' || error?.name === 'AbortError';
    console.error(`[graphql-api:llm] Error en ${contextLabel}:`, error?.message || error);
    throw new GraphQLError(
      isTimeout
        ? 'El servicio de IA tardó demasiado en responder. Por favor, intentá nuevamente.'
        : 'No se pudo completar la consulta con el servicio de IA en este momento. Intentá nuevamente.',
      { extensions: { code: isTimeout ? 'LLM_TIMEOUT' : 'LLM_ERROR' } }
    );
  }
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
  reviewsLimit = 10,
  prioritizeUserId = null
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
  const cleanPriorityUser =
    typeof prioritizeUserId === 'string' ? prioritizeUserId.trim() : '';

  const reviewFilter =
    status === 'READY'
      ? { movie_id: objId }
      : { movie_id: objId, rating: { $in: [1, 2, 3, 4, 5, '1', '2', '3', '4', '5'] } };

  const reviewDocs = cleanPriorityUser
    ? await reviewsCol
        .aggregate([
          { $match: reviewFilter },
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
    : await reviewsCol
        .find(reviewFilter, { projection: { user_email: 0 } })
        .sort({ date: -1, _id: -1 })
        .skip(skip)
        .limit(safeLimit)
        .toArray();

  const reviews = reviewDocs.map(mapReview);

  const object = await generateStructured(
    {
      model,
      schema: translationSchema,
      prompt: [
        `Traduce al idioma "${targetLang}" la sinopsis y las reseñas de la película "${detail.title}".`,
        'Reglas estrictas:',
        '- Preserva el título original de la película y nombres propios de actores, directores y personajes.',
        '- Mantén exactamente el mismo id en cada reseña.',
        '- Si plot o fullplot es null, devuélvelo como null.',
        '',
        'Datos a traducir (JSON):',
        JSON.stringify({
          originalTitle: detail.title,
          plot: detail.plot,
          fullplot: detail.fullplot,
          reviews: reviews.map((r) => ({ id: r.id, comment: r.comment })),
        }),
      ].join('\n'),
    },
    'translateMovie'
  );

  const expectedReviewIds = new Set(reviews.map((r) => r.id));
  const seenReviewIds = new Set();
  const safeReviews = (object.reviews || []).filter((r) => {
    if (!expectedReviewIds.has(r.id) || seenReviewIds.has(r.id)) return false;
    seenReviewIds.add(r.id);
    return true;
  });

  return {
    movieId: detail.id,
    originalTitle: detail.title,
    targetLang,
    plot: object.plot,
    fullplot: object.fullplot,
    reviews: safeReviews,
  };
}

const VALID_GENRES = [
  'Action',
  'Adventure',
  'Animation',
  'Biography',
  'Comedy',
  'Crime',
  'Documentary',
  'Drama',
  'Family',
  'Fantasy',
  'Film-Noir',
  'History',
  'Horror',
  'Music',
  'Musical',
  'Mystery',
  'Romance',
  'Sci-Fi',
  'Short',
  'Sport',
  'Thriller',
  'War',
  'Western',
];

const VALID_RATED = ['G', 'PG', 'PG-13', 'R', 'NC-17', 'TV-G', 'TV-PG', 'TV-14', 'TV-MA'];

const searchPlanSchema = z.object({
  isOpenEnded: z.boolean(),
  strictThemeMatch: z.boolean(),
  genres: z.array(z.string()),
  rated: z.array(z.string()),
  yearMin: z.number().int().nullable(),
  yearMax: z.number().int().nullable(),
  titleOrPersonTerms: z.array(z.string()),
  excludeTitles: z.array(z.string()),
  plotKeywordsEn: z.array(z.string()),
});

const cinephileSchema = z.object({
  answer: z.string(),
  suggestedMovieIds: z.array(z.string()).max(6),
});

function extractSagaPrefix(title) {
  const clean = String(title || '').trim();
  if (!clean) return null;

  const colonIdx = clean.indexOf(':');
  if (colonIdx >= 5) {
    return clean.slice(0, colonIdx).trim();
  }

  const andMatch = clean.match(/^([A-Z][\w'.-]+(?:\s+[A-Z][\w'.-]+){1,3})\s+and\s+the\s+/);
  if (andMatch && andMatch[1].length >= 6) {
    return andMatch[1].trim();
  }

  const sequelNumMatch = clean.match(/^(.{4,}?)\s+(?:[2-9]|II|III|IV|V|VI|Part\s+\d+)$/i);
  if (sequelNumMatch) {
    return sequelNumMatch[1].trim();
  }

  return null;
}

async function planCatalogSearch(model, message, historyContext) {
  const object = await generateStructured(
    {
      model,
      schema: searchPlanSchema,
      prompt: [
        'Convierte la consulta de cine del usuario en un plan de búsqueda estructurado en inglés para consultar una base MongoDB (sample_mflix).',
        'Reglas:',
        `- genres: elige solo valores exactos de [${VALID_GENRES.join(', ')}]. Para consultas infantiles/niños/ninios/chicos/familiares usa ["Family", "Animation"].`,
        `- rated: elige solo valores exactos de [${VALID_RATED.join(', ')}]. Si pide ATP, todo público o infantiles/niños incluye ["G", "PG"]. Si no menciona edad ni público infantil, déjalo vacío [].`,
        '- yearMin / yearMax: completa solo si menciona un año o década (ej. años 90 -> 1990 y 1999); si no, null.',
        '- titleOrPersonTerms: directores, actores o títulos concretos sobre los que el usuario pregunta directamente (ej. "¿Qué tienen en común Inception e Interstellar?" o "películas de Nolan"). NO pongas aquí películas que el usuario dijo que ya vio o le gustaron solo como referencia para pedir similares.',
        '- excludeTitles: títulos o nombres de sagas que el usuario dice que ya vio o le gustaron para pedir algo parecido (ej. "me gustó Harry Potter" -> excludeTitles: ["Harry Potter"], genres: ["Fantasy", "Adventure"], strictThemeMatch: false). Si pregunta para comparar películas, déjalo vacío [].',
        '- plotKeywordsEn: palabras clave simples en inglés (raíz corta, sin artículos) para buscar en plot/fullplot (ej. "wizard", "school", "twist", "space"). Déjalo vacío [] si solo pidió un género, audiencia general o similares a un título.',
        '- strictThemeMatch: true solo si pidió una trama/tema muy concreto (ej. "magos en un colegio", "pingüinos astronautas en Marte"); false si pidió un género, época, audiencia general o similares a una película que le gustó.',
        '- isOpenEnded: true solo si el usuario no indicó ningún criterio concreto (ej. "recomendame algo bueno", "sorprendeme").',
        '- Si el usuario responde afirmativamente ("sí", "dale", "mostrame") a una propuesta previa del asistente, establece strictThemeMatch: false, extrae los géneros de esa propuesta previa y deja plotKeywordsEn vacío [] salvo que haya nombrado un tema puntual.',
        '',
        historyContext,
        `Consulta actual del usuario: "${message}"`,
      ]
        .filter(Boolean)
        .join('\n'),
    },
    'planCatalogSearch'
  );

  const validGenreSet = new Set(VALID_GENRES);
  const validRatedSet = new Set(VALID_RATED);

  return {
    isOpenEnded: Boolean(object.isOpenEnded),
    strictThemeMatch: Boolean(object.strictThemeMatch),
    genres: (object.genres || []).filter((g) => validGenreSet.has(g)).slice(0, 4),
    rated: (object.rated || []).filter((r) => validRatedSet.has(r)).slice(0, 4),
    yearMin:
      typeof object.yearMin === 'number' && object.yearMin >= 1880 && object.yearMin <= 2030
        ? object.yearMin
        : null,
    yearMax:
      typeof object.yearMax === 'number' && object.yearMax >= 1880 && object.yearMax <= 2030
        ? object.yearMax
        : null,
    titleOrPersonTerms: (object.titleOrPersonTerms || [])
      .map((t) => t.trim())
      .filter((t) => t.length >= 2)
      .slice(0, 5),
    excludeTitles: (object.excludeTitles || [])
      .map((t) => t.trim())
      .filter((t) => t.length >= 2)
      .slice(0, 5),
    plotKeywordsEn: (object.plotKeywordsEn || [])
      .map((k) => k.trim())
      .filter((k) => k.length >= 2)
      .slice(0, 6),
  };
}

async function retrieveCatalogCandidates(moviesCol, plan, isReady) {
  // En Cold Start, imdb.votes puede ser string en registros corruptos.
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

  const buildPlotCondition = (kw) => {
    const rx = new RegExp(escapeRegex(kw), 'i');
    return { $or: [{ title: rx }, { plot: rx }, { fullplot: rx }] };
  };

  // Paso 2a: Si pidió similares a títulos que ya vio, consulta al motor de similitud y hereda sus géneros.
  const effectiveGenres = [...plan.genres];
  let effectiveStrict = plan.strictThemeMatch;
  if (plan.excludeTitles.length > 0) {
    effectiveStrict = false;
    for (const refTitle of plan.excludeTitles.slice(0, 2)) {
      const refDoc = await moviesCol.findOne(
        { title: { $regex: escapeRegex(refTitle), $options: 'i' } },
        { sort: { 'imdb.votes': -1 }, projection: { _id: 1, genres: 1 } }
      );
      if (refDoc?._id) {
        const refSummary = mapMovieSummary(refDoc);
        for (const g of refSummary.genres) {
          if (!effectiveGenres.includes(g)) effectiveGenres.push(g);
        }
        if (isReady) {
          const similarIds = await getSimilarMovieIds(String(refDoc._id), 15);
          const similarObjectIds = similarIds.map(toObjectId).filter(Boolean);
          if (similarObjectIds.length > 0) {
            const simDocs = await moviesCol.find({ _id: { $in: similarObjectIds } }).toArray();
            const byId = new Map(simDocs.map((d) => [String(d._id), d]));
            const orderedSims = similarIds.map((id) => byId.get(String(id))).filter(Boolean);
            appendUnique(orderedSims);
          }
        }
      }
    }
  }

  // Paso 2b: Búsqueda directa por títulos, directores o reparto mencionados.
  if (plan.titleOrPersonTerms.length > 0) {
    const personOrTitle = plan.titleOrPersonTerms.map((term) => {
      const rx = new RegExp(escapeRegex(term), 'i');
      return { $or: [{ title: rx }, { directors: rx }, { cast: rx }] };
    });
    const directDocs = await moviesCol
      .find({ ...numericVotesFilter, $or: personOrTitle })
      .sort({ 'imdb.votes': -1 })
      .limit(14)
      .toArray();
    appendUnique(directDocs);
  }

  // Paso 2c: Filtro estructurado por géneros, clasificación (rated) y rango de años.
  const structuredClauses = [];
  if (!isReady) structuredClauses.push(numericVotesFilter);
  if (effectiveGenres.length > 0) structuredClauses.push(buildGenreFilter(effectiveGenres));
  if (plan.rated.length > 0) structuredClauses.push({ rated: { $in: plan.rated } });
  if (plan.yearMin !== null || plan.yearMax !== null) {
    const yearCond = {};
    if (plan.yearMin !== null) yearCond.$gte = plan.yearMin;
    if (plan.yearMax !== null) yearCond.$lte = plan.yearMax;
    structuredClauses.push({ year: yearCond });
  }

  const hasStructuredFilter =
    effectiveGenres.length > 0 ||
    plan.rated.length > 0 ||
    plan.yearMin !== null ||
    plan.yearMax !== null;

  if (hasStructuredFilter) {
    const structuredFilter =
      structuredClauses.length === 1 ? structuredClauses[0] : { $and: structuredClauses };

    if (plan.plotKeywordsEn.length > 0) {
      const allKwDocs = await moviesCol
        .find({ $and: [structuredFilter, ...plan.plotKeywordsEn.map(buildPlotCondition)] })
        .sort({ 'imdb.votes': -1 })
        .limit(12)
        .toArray();
      appendUnique(allKwDocs);

      if (candidateDocs.length < 8 && !effectiveStrict) {
        const anyKwDocs = await moviesCol
          .find({ $and: [structuredFilter, { $or: plan.plotKeywordsEn.map(buildPlotCondition) }] })
          .sort({ 'imdb.votes': -1 })
          .limit(12)
          .toArray();
        appendUnique(anyKwDocs);
      }
    }

    if (!effectiveStrict && candidateDocs.length < 16) {
      const broadDocs = await moviesCol
        .find(structuredFilter)
        .sort({ 'imdb.votes': -1 })
        .limit(16)
        .toArray();
      appendUnique(broadDocs);
    }
  }

  // Paso 2d: Búsqueda por palabras clave traducidas sobre título y trama.
  if (plan.plotKeywordsEn.length > 0 && candidateDocs.length < 16) {
    const allPlotDocs = await moviesCol
      .find({
        $and: [
          ...(isReady ? [] : [numericVotesFilter]),
          ...plan.plotKeywordsEn.map(buildPlotCondition),
        ],
      })
      .sort({ 'imdb.votes': -1 })
      .limit(15)
      .toArray();
    appendUnique(allPlotDocs);

    if (candidateDocs.length < 8 && plan.plotKeywordsEn.length > 1) {
      // Para temas estrictos con >=3 palabras, exige al menos 2 coincidencias para evitar ruido.
      const pairClauses = [];
      for (let i = 0; i < Math.min(plan.plotKeywordsEn.length, 4); i += 1) {
        for (let j = i + 1; j < Math.min(plan.plotKeywordsEn.length, 4); j += 1) {
          pairClauses.push({
            $and: [
              buildPlotCondition(plan.plotKeywordsEn[i]),
              buildPlotCondition(plan.plotKeywordsEn[j]),
            ],
          });
        }
      }
      if (pairClauses.length > 0) {
        const pairDocs = await moviesCol
          .find({ ...numericVotesFilter, $or: pairClauses })
          .sort({ 'imdb.votes': -1 })
          .limit(12)
          .toArray();
        appendUnique(pairDocs);
      }
    }

    if (candidateDocs.length < 8 && !plan.strictThemeMatch) {
      const anyPlotDocs = await moviesCol
        .find({ ...numericVotesFilter, $or: plan.plotKeywordsEn.map(buildPlotCondition) })
        .sort({ 'imdb.votes': -1 })
        .limit(12)
        .toArray();
      appendUnique(anyPlotDocs);
    }
  }

  // Excluye películas o sagas que el usuario indicó que ya vio como referencia.
  if (plan.excludeTitles.length > 0 && candidateDocs.length > 0) {
    const excludeRegexes = plan.excludeTitles.map((t) => new RegExp(escapeRegex(t), 'i'));
    const filtered = candidateDocs.filter(
      (doc) => !excludeRegexes.some((rx) => rx.test(String(doc.title || '')))
    );
    candidateDocs.length = 0;
    candidateDocs.push(...filtered);
  }

  // Paso 2e: Incorpora la primera entrega cronológica cuando aparecen secuelas de una saga.
  const sagaPrefixes = new Set();
  for (const doc of candidateDocs.slice(0, 12)) {
    const prefix = extractSagaPrefix(doc.title);
    if (prefix) sagaPrefixes.add(prefix);
    if (sagaPrefixes.size >= 4) break;
  }
  if (sagaPrefixes.size > 0) {
    const firstEntries = [];
    for (const prefix of sagaPrefixes) {
      const earliest = await moviesCol
        .find({
          ...numericVotesFilter,
          title: { $regex: `^${escapeRegex(prefix)}(?:\\b|:|\\s)`, $options: 'i' },
          year: { $type: 'number' },
        })
        .sort({ year: 1, 'imdb.votes': -1 })
        .limit(2)
        .toArray();
      firstEntries.push(...earliest);
    }
    if (firstEntries.length > 0) {
      const existingById = new Map(candidateDocs.map((d) => [String(d._id), d]));
      const prioritized = [];
      const used = new Set();
      for (const doc of [...firstEntries, ...candidateDocs]) {
        const id = String(doc._id);
        if (!used.has(id)) {
          used.add(id);
          prioritized.push(existingById.get(id) || doc);
        }
      }
      candidateDocs.length = 0;
      candidateDocs.push(...prioritized);
    }
  }

  // Solo consulta populares globales cuando el pedido es abierto sin criterios específicos.
  if (plan.isOpenEnded && candidateDocs.length === 0) {
    const popularDocs = await moviesCol
      .find(numericVotesFilter)
      .sort({ 'imdb.votes': -1 })
      .limit(15)
      .toArray();
    appendUnique(popularDocs);
  }

  return candidateDocs;
}

async function buildUserHistoryContext(moviesCol, reviewsCol, userId) {
  if (!userId) return '';

  const recentReviews = await reviewsCol
    .find({ user_id: userId }, { projection: { user_email: 0 } })
    .sort({ date: -1 })
    .limit(5)
    .toArray();

  if (recentReviews.length === 0) return '';

  const reviewedIds = recentReviews.map((r) => r.movie_id).filter(Boolean);
  const reviewedMovies = reviewedIds.length
    ? await moviesCol
      .find({ _id: { $in: reviewedIds } }, { projection: { title: 1, genres: 1 } })
      .toArray()
    : [];
  const movieMetaMap = new Map(
    reviewedMovies.map((m) => [String(m._id), { title: m.title, genres: m.genres }])
  );

  return `Historial reciente del usuario ${userId} (solo referencia secundaria para desempatar, nunca reemplaza su pedido): ${JSON.stringify(
    recentReviews.map((r) => {
      const meta = movieMetaMap.get(String(r.movie_id));
      return {
        title: meta?.title || String(r.movie_id),
        genres: meta?.genres || [],
        rating: r.rating,
      };
    })
  )}`;
}

export async function askCinephileWithLlm(message, userId, history = []) {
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

  const safeHistory = Array.isArray(history)
    ? history
      .filter((h) => h && (h.role === 'user' || h.role === 'assistant') && typeof h.content === 'string')
      .slice(-6)
      .map((h) => ({ role: h.role, content: h.content.trim().slice(0, 600) }))
    : [];

  const historyContext =
    safeHistory.length > 0
      ? `Conversación previa:\n${safeHistory
        .map((h) => `${h.role === 'user' ? 'Usuario' : 'Asistente'}: ${h.content}`)
        .join('\n')}`
      : '';

  // Paso 1: Gemini interpreta la intención en lenguaje natural y arma el plan de búsqueda en inglés.
  const plan = await planCatalogSearch(model, trimmed, historyContext);

  const [candidateDocs, userContext] = await Promise.all([
    retrieveCatalogCandidates(moviesCol, plan, isReady),
    buildUserHistoryContext(moviesCol, reviewsCol, userId),
  ]);

  const catalogContext = candidateDocs.slice(0, 20).map((doc) => {
    const m = mapMovieDetail(doc);
    return {
      id: m.id,
      title: m.title,
      year: m.year,
      rated: m.rated,
      genres: m.genres,
      directors: m.directors.slice(0, 2),
      imdbRating: m.imdb?.rating ?? null,
      plot: m.plot,
    };
  });

  const excludedContext =
    plan.excludeTitles.length > 0
      ? `El usuario ya vio ${plan.excludeTitles.join(', ')} y busca películas SIMILARES pero distintas. Recomienda títulos afines de la lista provista y explica brevemente por qué le gustarán si disfrutó ${plan.excludeTitles.join(', ')} (NO digas que faltan en el catálogo).`
      : '';

  // Paso 3: Gemini selecciona películas válidas del contexto y redacta la respuesta en español.
  const object = await generateStructured(
    {
      model,
      schema: cinephileSchema,
      prompt: [
        'Eres el asistente cinéfilo experto de DCIC-Flix26. Responde siempre en español de forma cercana, clara y honesta.',
        'Reglas estrictas:',
        '- Recomienda ÚNICAMENTE películas del catálogo de contexto que cumplan genuinamente con lo que pide el usuario.',
        '- Si el catálogo de contexto está vacío o ninguna película coincide de verdad con la consulta, dilo con amabilidad, devuelve suggestedMovieIds vacío ([]) sin adjuntar tarjetas forzadas, y pregúntale si le gustaría explorar un género o temática parecida disponible para recomendárselas si dice que sí.',
        '- Si en la conversación previa le ofreciste explorar una alternativa y el usuario responde afirmativamente, ahora sí recomienda películas del catálogo de contexto que correspondan a esa alternativa.',
        '- Si hay varias películas de la misma saga o franquicia, recomienda primero la entrega inicial cronológica (la de menor año), salvo que el usuario pida explícitamente una secuela.',
        '- Nunca recomiendes ni incluyas en suggestedMovieIds una película o saga que el usuario dijo que ya vio o le gustó para pedir similares.',
        '- Nunca menciones expresiones internas como "catálogo de contexto", "JSON" ni "IDs"; hablá de forma natural sobre nuestro catálogo.',
        '- Devuelve en suggestedMovieIds únicamente los IDs exactos (campo `id`) de las películas del catálogo que recomiendes.',
        '',
        userContext,
        excludedContext,
        historyContext,
        `Catálogo disponible (contexto): ${JSON.stringify(catalogContext)}`,
        '',
        `Consulta actual del usuario: "${trimmed}"`,
      ]
        .filter(Boolean)
        .join('\n'),
    },
    'askCinephile'
  );

  const validMap = new Map(candidateDocs.map((doc) => [String(doc._id), mapMovieSummary(doc)]));
  const uniqueSuggestedIds = Array.from(new Set((object.suggestedMovieIds || []).map(String)));
  const suggestedMovies = uniqueSuggestedIds
    .map((id) => validMap.get(id))
    .filter(Boolean);

  return {
    answer: object.answer,
    suggestedMovies,
  };
}
