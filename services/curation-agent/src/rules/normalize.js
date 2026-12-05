const FIRST_YEAR = 1870;

export function parseYear(raw) {
  if (typeof raw !== 'string' && typeof raw !== 'number') return null;
  const lastYear = new Date().getUTCFullYear() + 1;
  for (const [match] of String(raw).matchAll(/(?<!\d)\d{4}(?!\d)/g)) {
    const year = Number(match);
    if (year >= FIRST_YEAR && year <= lastYear) return year;
  }
  return null;
}

export function parseRuntime(raw) {
  let minutes = null;
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    minutes = Math.trunc(raw);
  } else if (typeof raw === 'string') {
    const hoursAndMinutes = raw.match(/^\s*(\d+)\s*h\s*(\d+)\s*m(?:in)?\s*$/i);
    if (hoursAndMinutes) {
      minutes = Number(hoursAndMinutes[1]) * 60 + Number(hoursAndMinutes[2]);
    } else {
      const firstInteger = raw.match(/-?\d+/);
      if (firstInteger) minutes = Number(firstInteger[0]);
    }
  }
  return minutes !== null && minutes > 0 ? minutes : null;
}

export function normalizeGenres(raw) {
  const items = Array.isArray(raw) ? raw : [raw];
  const genres = items
    .filter((item) => typeof item === 'string')
    .flatMap((item) => item.split(/[,/|]/))
    .map((item) => item.trim())
    .filter(Boolean);
  return [...new Set(genres)];
}

export function parseImdbRating(raw) {
  const isNumericString = typeof raw === 'string' && /^\s*-?\d+(\.\d+)?\s*$/.test(raw);
  if (typeof raw !== 'number' && !isNumericString) return null;
  const rating = Number(raw);
  return rating >= 0 && rating <= 10 ? rating : null;
}

export function parseImdbVotes(raw) {
  if (typeof raw === 'number') return Number.isInteger(raw) && raw >= 0 ? raw : null;
  if (typeof raw !== 'string' || !/^\s*(\d{1,3}(,\d{3})+|\d+)\s*$/.test(raw)) return null;
  return Number(raw.replaceAll(',', ''));
}

export function parseImdbId(raw) {
  const isNumericString = typeof raw === 'string' && /^\s*\d+\s*$/.test(raw);
  if (typeof raw !== 'number' && !isNumericString) return null;
  const id = Number(raw);
  return Number.isInteger(id) && id > 0 ? id : null;
}

export function cleanTitle(raw) {
  return typeof raw === 'string' ? raw.replace(/\s+/g, ' ').trim() : '';
}

function buildUtcDate(year, month, day, hours = 0, minutes = 0, seconds = 0, millis = 0) {
  const date = new Date(Date.UTC(year, month - 1, day, hours, minutes, seconds, millis));
  const exists =
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day &&
    date.getUTCHours() === hours &&
    date.getUTCMinutes() === minutes &&
    date.getUTCSeconds() === seconds;
  return exists ? date : null;
}

// Solo se aceptan formatos explícitos: new Date("circa 2023") devolvería una fecha "válida".
// kind: 'date' | 'epoch' | 'iso' | 'slash' | 'ambiguous' | 'invalid'
export function parseDate(raw) {
  const invalid = { date: null, kind: 'invalid' };

  if (raw instanceof Date) {
    return Number.isNaN(raw.getTime()) ? invalid : { date: raw, kind: 'date' };
  }
  if (typeof raw === 'number') {
    return Number.isInteger(raw) && String(raw).length === 13
      ? { date: new Date(raw), kind: 'epoch' }
      : invalid;
  }
  if (typeof raw !== 'string') return invalid;

  const text = raw.trim();
  const iso = text.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}):(\d{2})(?:\.(\d+))?Z?)?$/);
  if (iso) {
    const [, year, month, day, hours = 0, minutes = 0, seconds = 0, fraction = ''] = iso;
    const millis = Number(fraction.padEnd(3, '0').slice(0, 3));
    const date = buildUtcDate(+year, +month, +day, +hours, +minutes, +seconds, millis);
    return date ? { date, kind: 'iso' } : invalid;
  }

  const slash = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (slash) {
    const first = Number(slash[1]);
    const second = Number(slash[2]);
    const isMonthFirst = second > 12;
    const date = buildUtcDate(
      Number(slash[3]),
      isMonthFirst ? first : second,
      isMonthFirst ? second : first
    );
    if (!date) return invalid;
    return { date, kind: first <= 12 && second <= 12 ? 'ambiguous' : 'slash' };
  }

  return invalid;
}
