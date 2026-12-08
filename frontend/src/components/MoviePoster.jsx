import { useEffect, useMemo, useState } from 'react';
import { Film } from 'lucide-react';

function buildMetahubPosterUrl(imdbId) {
  const num = Number(imdbId);
  if (!Number.isFinite(num) || num <= 0) return null;
  const ttId = `tt${String(Math.trunc(num)).padStart(7, '0')}`;
  return `https://images.metahub.space/poster/medium/${ttId}/img`;
}

export default function MoviePoster({
  poster,
  imdbId,
  title,
  year,
  className = '',
  imgClassName = '',
  children,
}) {
  const candidates = useMemo(() => {
    const urls = [];
    if (typeof poster === 'string' && poster.trim()) {
      urls.push(poster.trim());
    }
    // Segundo intento por IMDb ID cuando la URL original del dataset devuelve 404.
    const fallbackUrl = buildMetahubPosterUrl(imdbId);
    if (fallbackUrl && !urls.includes(fallbackUrl)) {
      urls.push(fallbackUrl);
    }
    return urls;
  }, [poster, imdbId]);

  const [sourceIndex, setSourceIndex] = useState(0);

  useEffect(() => {
    setSourceIndex(0);
  }, [poster, imdbId]);

  const currentSrc = candidates[sourceIndex] || null;

  return (
    <div
      className={`relative aspect-[2/3] w-full overflow-hidden rounded-lg bg-[#151922] ${className}`}
    >
      {currentSrc ? (
        <img
          src={currentSrc}
          alt={title || 'Póster de película'}
          loading="lazy"
          onError={() => setSourceIndex((prev) => prev + 1)}
          className={`h-full w-full object-cover transition-transform duration-300 ${imgClassName}`}
        />
      ) : (
        <div className="flex h-full w-full flex-col items-center justify-center border border-[#262C3A] bg-gradient-to-b from-[#1A2131] via-[#131823] to-[#0B0D12] p-4 text-center">
          <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full border border-[#262C3A] bg-[#151922]/90 text-[#64748B]">
            <Film className="h-5 w-5" />
          </div>
          <p className="line-clamp-3 text-sm font-semibold leading-snug text-[#F8FAFC]">
            {title || 'Sin título'}
          </p>
          {year ? (
            <span className="mt-1.5 font-mono text-xs text-[#64748B]">{year}</span>
          ) : null}
        </div>
      )}
      {children}
    </div>
  );
}
