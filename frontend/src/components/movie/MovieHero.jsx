import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  Award,
  Check,
  Clock,
  Lock,
  MessageSquare,
  Plus,
  Star,
} from 'lucide-react';
import MoviePoster from '../MoviePoster.jsx';
import { formatRated } from '../../utils/formatRated.js';

function cleanWriterNames(writers) {
  if (!Array.isArray(writers)) return [];
  const seen = new Set();
  const result = [];
  for (const raw of writers) {
    // Remueve anotaciones de rol entre paréntesis propias de sample_mflix.
    const cleaned = String(raw || '')
      .replace(/\s*\([^)]*\)/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (cleaned && !seen.has(cleaned.toLowerCase())) {
      seen.add(cleaned.toLowerCase());
      result.push(cleaned);
    }
  }
  return result;
}

function formatAwardsCount(awards) {
  if (!awards) return '';
  const wins = Number(awards.wins) || 0;
  const nominations = Number(awards.nominations) || 0;
  const parts = [];
  if (wins > 0) {
    parts.push(`${wins} ${wins === 1 ? 'premio ganado' : 'premios ganados'}`);
  }
  if (nominations > 0) {
    parts.push(`${nominations} ${nominations === 1 ? 'nominación' : 'nominaciones'}`);
  }
  return parts.join(' · ');
}

function formatVotes(votes) {
  if (!votes) return null;
  if (votes >= 1_000_000) return `${(votes / 1_000_000).toFixed(1)}M`;
  if (votes >= 1_000) return `${Math.round(votes / 1_000)}k`;
  return String(votes);
}

export default function MovieHero({
  movie,
  originalTitle,
  saved,
  isReady = true,
  onToggleWatchlist,
  onScrollToReviews,
}) {
  const cleanedWriters = cleanWriterNames(movie.writers);
  const ratedInfo = formatRated(movie.rated);
  const awardsSummary = formatAwardsCount(movie.awards);

  return (
    <section className="relative overflow-hidden border-b border-[#262C3A]/70">
      {movie.poster ? (
        <div className="pointer-events-none absolute inset-0 overflow-hidden">
          <img
            src={movie.poster}
            alt=""
            aria-hidden="true"
            className="h-full w-full scale-110 object-cover opacity-20 blur-2xl"
            onError={(e) => {
              e.currentTarget.style.display = 'none';
            }}
          />
          <div className="absolute inset-0 bg-gradient-to-r from-[#0B0D12] via-[#0B0D12]/85 to-[#0B0D12]/60" />
          <div className="absolute inset-0 bg-gradient-to-t from-[#0B0D12] via-transparent to-[#0B0D12]/80" />
        </div>
      ) : (
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-[#131927] to-[#0B0D12]" />
      )}

      <div className="relative mx-auto max-w-7xl px-4 pb-12 pt-6 sm:px-6 lg:px-8">
        <div className="mb-8">
          <Link
            to="/"
            className="inline-flex items-center gap-2 rounded-lg border border-[#262C3A] bg-[#151922]/90 px-3.5 py-2 text-xs font-medium text-[#CBD5E1] transition-colors hover:border-[#3B4459] hover:bg-[#1E2433] hover:text-white"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Volver al catálogo
          </Link>
        </div>

        <div className="flex flex-col gap-8 md:flex-row md:items-start lg:gap-10">
          <div className="mx-auto w-56 shrink-0 sm:w-64 md:mx-0 lg:w-72">
            <div className="overflow-hidden rounded-xl border border-white/10 shadow-2xl shadow-black/70">
              <MoviePoster
                poster={movie.poster}
                imdbId={movie.imdb?.id}
                title={movie.title}
                year={movie.year}
              />
            </div>
          </div>

          <div className="min-w-0 flex-1">
            <h1 className="text-3xl font-extrabold tracking-tight text-[#F8FAFC] sm:text-5xl">
              {originalTitle || movie.title}
              <span className="text-[#E50914]">.</span>
            </h1>

            <div className="mt-4 flex flex-wrap items-center gap-3 text-sm text-[#CBD5E1]">
              {movie.year ? <span className="font-mono font-medium">{movie.year}</span> : null}
              {ratedInfo ? (
                <>
                  <span className="text-[#475569]">·</span>
                  <span
                    title={ratedInfo.description}
                    className="rounded border border-[#3B4459] bg-[#151922]/80 px-2 py-0.5 font-mono text-xs font-semibold text-[#F8FAFC]"
                  >
                    {ratedInfo.label}
                  </span>
                </>
              ) : null}
              {movie.runtime ? (
                <>
                  <span className="text-[#475569]">·</span>
                  <span className="inline-flex items-center gap-1.5">
                    <Clock className="h-3.5 w-3.5 text-[#94A3B8]" />
                    {movie.runtime} min
                  </span>
                </>
              ) : null}
              {movie.languages?.length > 0 ? (
                <>
                  <span className="text-[#475569]">·</span>
                  <span>{movie.languages.slice(0, 3).join(', ')}</span>
                </>
              ) : null}
            </div>

            {movie.genres?.length > 0 ? (
              <div className="mt-4 flex flex-wrap items-center gap-2">
                {movie.genres.map((genre) => (
                  <Link
                    key={genre}
                    to={`/?genre=${encodeURIComponent(genre)}#catalog-section`}
                    className="rounded-full border border-[#E50914]/45 bg-[#E50914]/15 px-3.5 py-1 text-xs font-semibold tracking-wide text-[#FFE4E6] transition-all hover:border-[#E50914] hover:bg-[#E50914] hover:text-white"
                  >
                    {genre}
                  </Link>
                ))}
              </div>
            ) : null}

            <div className="mt-5 flex flex-wrap items-center gap-3">
              {typeof movie.imdb?.rating === 'number' ? (
                <div className="flex items-center gap-2.5 rounded-lg border border-[#262C3A] bg-[#151922]/90 px-3.5 py-2">
                  <span className="rounded bg-[#F59E0B] px-1.5 py-0.5 text-[11px] font-extrabold text-[#0B0D12]">
                    IMDb
                  </span>
                  <span className="inline-flex items-center gap-1 text-base font-bold text-[#F8FAFC]">
                    <Star className="h-4 w-4 fill-[#F59E0B] text-[#F59E0B]" />
                    {movie.imdb.rating.toFixed(1)}
                    <span className="text-xs font-normal text-[#64748B]">/ 10</span>
                  </span>
                  {movie.imdb.votes ? (
                    <span className="font-mono text-[11px] text-[#64748B]">
                      ({formatVotes(movie.imdb.votes)})
                    </span>
                  ) : null}
                </div>
              ) : null}

              {typeof movie.metacritic === 'number' ? (
                <div className="flex items-center gap-2.5 rounded-lg border border-[#262C3A] bg-[#151922]/90 px-3.5 py-2">
                  <span
                    className={`inline-flex h-7 items-center justify-center rounded border px-2 font-mono text-xs font-bold ${
                      movie.metacritic >= 61
                        ? 'border-[#10B981]/50 bg-[#10B981]/15 text-[#10B981]'
                        : movie.metacritic >= 40
                          ? 'border-[#F59E0B]/50 bg-[#F59E0B]/15 text-[#F59E0B]'
                          : 'border-[#E50914]/50 bg-[#E50914]/15 text-[#FCA5A5]'
                    }`}
                  >
                    {movie.metacritic}/100
                  </span>
                  <div className="leading-tight">
                    <div className="text-xs font-semibold text-[#F8FAFC]">Metacritic</div>
                    <div className="text-[11px] text-[#94A3B8]">Crítica profesional</div>
                  </div>
                </div>
              ) : null}
            </div>

            {awardsSummary ? (
              <div className="mt-5 inline-flex items-center gap-2 rounded-lg border border-[#F59E0B]/20 bg-[#292011]/40 px-3 py-1.5 text-xs text-[#FDE68A]">
                <Award className="h-4 w-4 shrink-0 text-[#F59E0B]" />
                <span>{awardsSummary}</span>
              </div>
            ) : null}

            <dl className="mt-6 grid grid-cols-1 gap-y-2.5 text-sm sm:grid-cols-[96px_1fr] sm:gap-x-4">
              {movie.directors?.length > 0 ? (
                <>
                  <dt className="text-[#64748B]">Dirección</dt>
                  <dd className="font-medium text-[#F8FAFC]">{movie.directors.join(', ')}</dd>
                </>
              ) : null}
              {movie.cast?.length > 0 ? (
                <>
                  <dt className="text-[#64748B]">Reparto</dt>
                  <dd className="text-[#CBD5E1]">{movie.cast.slice(0, 6).join(', ')}</dd>
                </>
              ) : null}
              {cleanedWriters.length > 0 ? (
                <>
                  <dt className="text-[#64748B]">Guionistas</dt>
                  <dd className="text-[#CBD5E1]">{cleanedWriters.slice(0, 4).join(', ')}</dd>
                </>
              ) : null}
              {movie.countries?.length > 0 ? (
                <>
                  <dt className="text-[#64748B]">
                    {movie.countries.length === 1 ? 'País' : 'Países'}
                  </dt>
                  <dd className="text-[#CBD5E1]">{movie.countries.slice(0, 4).join(', ')}</dd>
                </>
              ) : null}
            </dl>

            <div className="mt-7 flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={!isReady}
                onClick={onToggleWatchlist}
                title={
                  !isReady ? 'Disponible cuando finalice la curación del catálogo' : undefined
                }
                className={`inline-flex items-center gap-2 rounded-lg px-5 py-2.5 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                  saved
                    ? 'border border-[#10B981]/50 bg-[#10B981]/15 text-[#10B981] hover:bg-[#10B981]/25'
                    : 'bg-[#E50914] text-white hover:bg-[#F6121D]'
                }`}
              >
                {!isReady ? (
                  <Lock className="h-4 w-4" />
                ) : saved ? (
                  <Check className="h-4 w-4" />
                ) : (
                  <Plus className="h-4 w-4" />
                )}
                {saved ? 'En mi lista' : 'Agregar a mi lista'}
              </button>

              <button
                type="button"
                onClick={onScrollToReviews}
                className="inline-flex items-center gap-2 rounded-lg border border-[#262C3A] bg-[#151922]/90 px-5 py-2.5 text-sm font-medium text-[#F8FAFC] transition-colors hover:bg-[#1E2433]"
              >
                <MessageSquare className="h-4 w-4 text-[#94A3B8]" />
                Escribir una reseña
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
