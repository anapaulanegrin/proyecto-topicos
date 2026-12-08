import { Link } from 'react-router-dom';
import { ArrowRight, Sparkles, Star } from 'lucide-react';
import MoviePoster from './MoviePoster.jsx';
import { formatRated } from '../utils/formatRated.js';

export default function MovieCard({
  movie,
  variant = 'catalog',
  rank,
  isPopular = false,
  className = '',
}) {
  if (!movie) return null;

  const imdbRating =
    typeof movie.imdb?.rating === 'number' ? movie.imdb.rating.toFixed(1) : null;
  const communityRating =
    typeof movie.communityRating === 'number' ? movie.communityRating.toFixed(1) : null;
  const displayRating = imdbRating || communityRating;
  const genres = Array.isArray(movie.genres) ? movie.genres.slice(0, 2) : [];
  const ratedInfo = formatRated(movie.rated);

  if (variant === 'recommended') {
    return (
      <Link
        to={`/movie/${movie.id}`}
        className={`group relative block overflow-hidden rounded-xl border border-[#262C3A] bg-[#151922] transition-all duration-300 hover:-translate-y-1 hover:border-[#3B4459] hover:shadow-xl hover:shadow-black/50 focus:outline-none focus:ring-2 focus:ring-[#E50914] ${className}`}
      >
        <MoviePoster
          poster={movie.poster}
          imdbId={movie.imdb?.id}
          title={movie.title}
          year={movie.year}
          className="rounded-xl"
          imgClassName="group-hover:scale-105"
        >
          <div className="absolute left-3 top-3 z-10 inline-flex items-center gap-1.5 rounded-md border border-white/10 bg-[#0B0D12]/80 px-2.5 py-1 text-[11px] font-medium text-[#F8FAFC] backdrop-blur-md">
            <Sparkles className="h-3 w-3 text-[#F59E0B]" />
            <span>{rank ? `Recomendada #${rank}` : 'Para vos'}</span>
          </div>

          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-3/5 bg-gradient-to-t from-[#0B0D12] via-[#0B0D12]/80 to-transparent" />

          <div className="absolute inset-x-0 bottom-0 z-10 p-3.5">
            {genres.length > 0 ? (
              <p className="truncate text-[11px] font-medium text-[#CBD5E1]/90">
                {genres.join(' · ')}
              </p>
            ) : null}
            <h3 className="mt-1 line-clamp-2 text-base font-bold leading-snug text-[#F8FAFC] transition-colors group-hover:text-white">
              {movie.title}
            </h3>
            <div className="mt-2 flex items-center gap-2 text-xs text-[#94A3B8]">
              {movie.year ? <span className="font-mono">{movie.year}</span> : null}
              {movie.year && displayRating ? <span className="text-[#475569]">·</span> : null}
              {displayRating ? (
                <span className="inline-flex items-center gap-1 font-semibold text-[#F59E0B]">
                  <Star className="h-3.5 w-3.5 fill-[#F59E0B] text-[#F59E0B]" />
                  {displayRating}
                  <span className="font-normal text-[#94A3B8]">
                    {imdbRating ? 'IMDb' : 'Com.'}
                  </span>
                </span>
              ) : null}
            </div>
          </div>
        </MoviePoster>
      </Link>
    );
  }

  const badgePosition = variant === 'similar' ? 'right-2.5 top-2.5' : 'left-2.5 top-2.5';

  return (
    <Link
      to={`/movie/${movie.id}`}
      className={`group flex flex-col focus:outline-none ${className}`}
    >
      <div className="relative overflow-hidden rounded-xl border border-[#262C3A]/80 bg-[#151922] transition-all duration-300 group-hover:-translate-y-0.5 group-hover:border-[#3B4459] group-hover:shadow-lg group-hover:shadow-black/40 group-focus:ring-2 group-focus:ring-[#E50914]">
        <MoviePoster
          poster={movie.poster}
          imdbId={movie.imdb?.id}
          title={movie.title}
          year={movie.year}
          className="rounded-xl"
          imgClassName="group-hover:scale-105"
        >
          {displayRating ? (
            <div
              className={`absolute ${badgePosition} z-10 inline-flex items-center gap-1 rounded-md border border-white/10 bg-[#0B0D12]/85 px-2 py-1 text-xs font-semibold text-[#F59E0B] backdrop-blur-sm`}
            >
              <Star className="h-3.5 w-3.5 fill-[#F59E0B] text-[#F59E0B]" />
              <span>{displayRating}</span>
              <span className="text-[11px] font-normal text-[#94A3B8]">
                {imdbRating ? 'IMDb' : 'Com.'}
              </span>
            </div>
          ) : null}

          {isPopular && variant === 'catalog' ? (
            <div className="absolute bottom-2.5 left-2.5 z-10 inline-flex items-center gap-1.5 rounded border border-white/10 bg-[#0B0D12]/85 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-[#F8FAFC] backdrop-blur-sm">
              <span className="h-1.5 w-1.5 rounded-full bg-[#E50914]" />
              Popular
            </div>
          ) : null}

          <div className="absolute inset-0 z-10 flex items-center justify-center bg-[#0B0D12]/55 opacity-0 backdrop-blur-[1px] transition-opacity duration-200 group-hover:opacity-100">
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-white/20 bg-[#151922]/90 px-3 py-1.5 text-xs font-semibold text-[#F8FAFC] shadow-lg">
              Ver detalles
              <ArrowRight className="h-3.5 w-3.5" />
            </span>
          </div>
        </MoviePoster>
      </div>

      <div className="mt-2.5 px-0.5">
        <h3 className="truncate text-sm font-bold text-[#F8FAFC] transition-colors group-hover:text-white">
          {movie.title}
        </h3>
        <div className="mt-1 flex items-center gap-1.5 text-xs text-[#94A3B8]">
          {movie.year ? <span className="font-mono">{movie.year}</span> : null}
          {movie.year && (ratedInfo || movie.reviewCount > 0) ? (
            <span className="text-[#475569]">·</span>
          ) : null}
          {ratedInfo ? (
            <span
              title={ratedInfo.description}
              className="truncate rounded border border-[#262C3A] bg-[#151922] px-1.5 py-0.2 font-mono text-[10px] font-medium text-[#CBD5E1]"
            >
              {ratedInfo.label}
            </span>
          ) : movie.reviewCount > 0 ? (
            <span className="truncate">
              {movie.reviewCount} {movie.reviewCount === 1 ? 'reseña' : 'reseñas'}
            </span>
          ) : null}
        </div>
        {genres.length > 0 ? (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {genres.map((genre) => (
              <span
                key={genre}
                className="rounded border border-[#262C3A] bg-[#151922] px-2 py-0.5 text-[11px] font-medium text-[#94A3B8]"
              >
                {genre}
              </span>
            ))}
          </div>
        ) : null}
      </div>
    </Link>
  );
}
