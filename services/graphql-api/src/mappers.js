export function escapeRegex(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function parseYear(raw) {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    const candidate = Math.abs(Math.trunc(raw));
    return candidate >= 1850 && candidate <= 2035 ? candidate : null;
  }
  if (typeof raw === 'string') {
    const match = raw.match(/(\d{4})/);
    if (!match) return null;
    const candidate = Number.parseInt(match[1], 10);
    return candidate >= 1850 && candidate <= 2035 ? candidate : null;
  }
  return null;
}

export function parseRuntime(raw) {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    const val = Math.trunc(raw);
    return val > 0 ? val : null;
  }
  if (typeof raw === 'string') {
    const hoursAndMinutes = raw.match(/^\s*(\d+)\s*h\s*(\d+)\s*m(?:in)?\s*$/i);
    if (hoursAndMinutes) {
      const val = Number.parseInt(hoursAndMinutes[1], 10) * 60 + Number.parseInt(hoursAndMinutes[2], 10);
      return val > 0 ? val : null;
    }
    const match = raw.match(/(-?\d+)/);
    if (!match) return null;
    const val = Number.parseInt(match[1], 10);
    return val > 0 ? val : null;
  }
  return null;
}

export function parseStringArray(raw) {
  if (!raw) return [];
  if (Array.isArray(raw)) {
    return raw
      .flatMap((item) => (typeof item === 'string' ? item.split(/[/,|]/) : []))
      .map((item) => item.trim())
      .filter(Boolean);
  }
  if (typeof raw === 'string') {
    return raw
      .split(/[/,|]/)
      .map((item) => item.trim())
      .filter(Boolean);
  }
  return [];
}

export function parseSimpleStringArray(raw) {
  if (!raw) return [];
  if (Array.isArray(raw)) {
    return raw
      .filter((item) => typeof item === 'string')
      .map((item) => item.trim())
      .filter(Boolean);
  }
  if (typeof raw === 'string') {
    return raw
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);
  }
  return [];
}

export function parsePositiveInt(raw) {
  if (raw === null || raw === undefined || raw === '') return null;
  const normalized =
    typeof raw === 'string' && /^\s*\d{1,3}(,\d{3})+\s*$/.test(raw)
      ? raw.replaceAll(',', '')
      : raw;
  const num = Number(normalized);
  if (!Number.isFinite(num)) return null;
  const intVal = Math.trunc(num);
  return intVal >= 0 ? intVal : null;
}

export function parseImdb(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const id = parsePositiveInt(raw.id);
  let rating = null;
  if (raw.rating !== null && raw.rating !== undefined && raw.rating !== '') {
    const parsed = Number(raw.rating);
    if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 10) {
      rating = parsed;
    }
  }
  const votes = parsePositiveInt(raw.votes);
  if (id === null && rating === null && votes === null) return null;
  return { id, rating, votes };
}

export function parseAwards(raw) {
  if (!raw || typeof raw !== 'object') return null;
  return {
    wins: parsePositiveInt(raw.wins),
    nominations: parsePositiveInt(raw.nominations),
    text: typeof raw.text === 'string' && raw.text.trim() ? raw.text.trim() : null,
  };
}

export function parseDateString(raw) {
  if (!raw) return '';
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    return raw.toISOString();
  }
  if (typeof raw === 'string') {
    const parsed = new Date(raw);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed.toISOString();
    }
    return raw.trim();
  }
  if (typeof raw === 'object' && raw.$date) {
    return parseDateString(raw.$date);
  }
  return '';
}

export function mapMovieSummary(doc) {
  const stats = doc.communityStats || {};
  const avgRating =
    typeof stats.avgRating === 'number' && Number.isFinite(stats.avgRating)
      ? Number(stats.avgRating.toFixed(2))
      : null;
  const reviewCount =
    typeof stats.reviewCount === 'number' && Number.isFinite(stats.reviewCount)
      ? Math.max(0, Math.trunc(stats.reviewCount))
      : typeof doc.num_mflix_comments === 'number' && Number.isFinite(doc.num_mflix_comments)
        ? Math.max(0, Math.trunc(doc.num_mflix_comments))
        : 0;

  return {
    id: String(doc._id),
    title: typeof doc.title === 'string' ? doc.title.trim() : 'Sin título',
    year: parseYear(doc.year),
    genres: parseStringArray(doc.genres),
    poster: typeof doc.poster === 'string' && doc.poster.trim() ? doc.poster.trim() : null,
    rated: typeof doc.rated === 'string' && doc.rated.trim() ? doc.rated.trim() : null,
    imdb: parseImdb(doc.imdb),
    communityRating: avgRating,
    reviewCount,
  };
}

export function mapMovieDetail(doc) {
  const summary = mapMovieSummary(doc);
  return {
    ...summary,
    runtime: parseRuntime(doc.runtime),
    directors: parseSimpleStringArray(doc.directors),
    cast: parseSimpleStringArray(doc.cast),
    writers: parseSimpleStringArray(doc.writers),
    countries: parseSimpleStringArray(doc.countries),
    languages: parseSimpleStringArray(doc.languages),
    plot: typeof doc.plot === 'string' && doc.plot.trim() ? doc.plot.trim() : null,
    fullplot: typeof doc.fullplot === 'string' && doc.fullplot.trim() ? doc.fullplot.trim() : null,
    metacritic: parsePositiveInt(doc.metacritic),
    awards: parseAwards(doc.awards),
  };
}

export function mapReview(doc) {
  const parsedRating = Number.parseInt(String(doc.rating), 10);
  const safeRating =
    Number.isFinite(parsedRating) && parsedRating >= 1 && parsedRating <= 5 ? parsedRating : 3;

  return {
    id: String(doc._id),
    userId: typeof doc.user_id === 'string' ? doc.user_id : 'unknown',
    userName: typeof doc.user_name === 'string' ? doc.user_name : 'Usuario',
    rating: safeRating,
    comment: typeof doc.comment === 'string' ? doc.comment.trim() : '',
    date: parseDateString(doc.date),
    source: typeof doc.source === 'string' ? doc.source : 'SEED',
  };
}

export function serializeMixed(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}
