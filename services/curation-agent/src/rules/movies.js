import {
  cleanTitle,
  normalizeGenres,
  parseDate,
  parseImdbId,
  parseImdbRating,
  parseImdbVotes,
  parseRuntime,
  parseYear,
} from './normalize.js';

const isMissing = (value) => value === undefined || value === null;

// Un campo ausente que queda en null no es una corrección
const wasChanged = (raw, clean) => !isMissing(raw) && raw !== clean;

function createDiff() {
  const before = {};
  const after = {};
  return {
    before,
    after,
    add(field, rawValue, cleanValue) {
      before[field] = rawValue;
      after[field] = cleanValue;
    },
    isEmpty: () => Object.keys(before).length === 0,
  };
}

// R2, R3, R4 y la conversión de lastupdated (R6)
export function normalizeMovie(raw, audit) {
  const movie = {
    ...raw,
    title: cleanTitle(raw.title),
    year: parseYear(raw.year),
    runtime: parseRuntime(raw.runtime),
    genres: normalizeGenres(raw.genres),
  };

  if (typeof raw.lastupdated === 'string') {
    movie.lastupdated = parseDate(raw.lastupdated).date;
    audit.extra.movieLastUpdatedConverted += 1;
  }

  const yearRuntime = createDiff();
  for (const [field, metric] of [['year', 'yearsNormalized'], ['runtime', 'runtimesFixed']]) {
    if (!wasChanged(raw[field], movie[field])) continue;
    audit.metrics[metric] += 1;
    yearRuntime.add(field, raw[field], movie[field]);
  }
  if (!yearRuntime.isEmpty()) {
    audit.record('MOVIE', raw._id, 'YEAR_RUNTIME', yearRuntime.before, yearRuntime.after,
      'Año o duración con tipo o valor inválido normalizado.');
  }

  if (!isMissing(raw.genres) && JSON.stringify(raw.genres) !== JSON.stringify(movie.genres)) {
    audit.metrics.genresNormalized += 1;
    audit.record('MOVIE', raw._id, 'GENRES', { genres: raw.genres }, { genres: movie.genres },
      'Géneros convertidos a un arreglo sin espacios sobrantes ni repetidos.');
  }

  const imdbTitle = createDiff();
  if (wasChanged(raw.title, movie.title)) {
    audit.metrics.titlesTrimmed += 1;
    imdbTitle.add('title', raw.title, movie.title);
  }
  if (raw.imdb) {
    movie.imdb = {
      ...raw.imdb,
      rating: parseImdbRating(raw.imdb.rating),
      votes: parseImdbVotes(raw.imdb.votes),
    };
    if (wasChanged(raw.imdb.rating, movie.imdb.rating)) {
      audit.metrics.imdbRatingsFixed += 1;
      imdbTitle.add('imdbRating', raw.imdb.rating, movie.imdb.rating);
    }
    if (wasChanged(raw.imdb.votes, movie.imdb.votes)) {
      audit.extra.imdbVotesNormalized += 1;
      imdbTitle.add('imdbVotes', raw.imdb.votes, movie.imdb.votes);
    }
  }
  if (!imdbTitle.isEmpty()) {
    audit.record('MOVIE', raw._id, 'IMDB_TITLE', imdbTitle.before, imdbTitle.after,
      'Título o datos de IMDb con formato o valor inválido normalizados.');
  }

  return movie;
}

function titleKey(title) {
  return title.normalize('NFD').replace(/\p{Mn}/gu, '').replace(/\s+/g, ' ').trim().toLowerCase();
}

function isFilled(value) {
  if (isMissing(value) || value === '') return false;
  if (Array.isArray(value)) return value.length > 0;
  if (value instanceof Date) return true;
  return typeof value !== 'object' || Object.keys(value).length > 0;
}

function completeness(movie) {
  return Object.entries(movie).filter(([field, value]) => field !== '_id' && isFilled(value)).length;
}

function compareCandidates(a, b) {
  return (
    completeness(b) - completeness(a) ||
    (b.imdb?.votes ?? -1) - (a.imdb?.votes ?? -1) ||
    String(a._id).localeCompare(String(b._id))
  );
}

// Subagrupa una clave título+año por imdb.id; sin id solo se fusiona si hay un único id posible
function splitByImdbId(group) {
  const byId = new Map();
  const withoutId = [];
  for (const movie of group) {
    const id = parseImdbId(movie.imdb?.id);
    if (id === null) withoutId.push(movie);
    else if (byId.has(id)) byId.get(id).push(movie);
    else byId.set(id, [movie]);
  }
  const subgroups = [...byId.values()];
  if (subgroups.length === 1) {
    subgroups[0].push(...withoutId);
    return subgroups;
  }
  return [...subgroups, ...withoutId.map((movie) => [movie])];
}

// R1: devuelve las películas ganadoras y el mapa oldId -> canonicalId (incluye las ganadoras)
export function deduplicateMovies(movies, audit) {
  const groups = new Map();
  for (const movie of movies) {
    const key = `${titleKey(movie.title)}\u0000${movie.year}`;
    if (groups.has(key)) groups.get(key).push(movie);
    else groups.set(key, [movie]);
  }

  const winners = [];
  const idMap = new Map();
  for (const group of groups.values()) {
    for (const duplicates of splitByImdbId(group)) {
      const [winner, ...losers] = [...duplicates].sort(compareCandidates);
      winners.push(winner);
      idMap.set(String(winner._id), winner._id);
      for (const loser of losers) {
        idMap.set(String(loser._id), winner._id);
        audit.metrics.moviesDeduplicated += 1;
        audit.record('MOVIE', loser._id, 'MOVIE_DEDUP',
          { _id: String(loser._id), title: loser.title, year: loser.year, imdbId: loser.imdb?.id ?? null },
          { canonicalId: String(winner._id) },
          'Película duplicada (mismo título, año e imdb.id); se conserva el registro más completo.');
      }
    }
  }
  return { movies: winners, idMap };
}
