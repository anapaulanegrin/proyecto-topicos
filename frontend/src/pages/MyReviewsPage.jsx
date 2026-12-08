import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@apollo/client';
import { ArrowLeft, ArrowRight, Loader2, MessageSquare, Sparkles } from 'lucide-react';
import { GET_USER_REVIEWS } from '../graphql/queries.js';
import { getUserInitials, useUser } from '../context/UserContext.jsx';
import ColdStartBanner from '../components/ColdStartBanner.jsx';
import MoviePoster from '../components/MoviePoster.jsx';
import StarRating from '../components/StarRating.jsx';
import Pagination from '../components/Pagination.jsx';

const REVIEWS_PER_PAGE = 15;

function formatReviewDate(dateStr) {
  if (!dateStr) return '';
  const parsed = new Date(dateStr);
  if (Number.isNaN(parsed.getTime())) return dateStr;
  return new Intl.DateTimeFormat('es-AR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(parsed);
}

export default function MyReviewsPage() {
  const { activeUser } = useUser();
  const [page, setPage] = useState(1);

  useEffect(() => {
    setPage(1);
  }, [activeUser?.userId]);

  const { data, previousData, loading, error } = useQuery(GET_USER_REVIEWS, {
    variables: {
      userId: activeUser?.userId || '',
      page,
      limit: REVIEWS_PER_PAGE,
    },
    skip: !activeUser?.userId,
    fetchPolicy: 'cache-and-network',
  });

  const reviewsPage = data?.userReviews ?? previousData?.userReviews;
  const items = reviewsPage?.items ?? [];
  const total = reviewsPage?.total ?? 0;
  const totalPages = reviewsPage?.totalPages ?? 1;

  const startIdx = total === 0 ? 0 : (page - 1) * REVIEWS_PER_PAGE + 1;
  const endIdx = Math.min(page * REVIEWS_PER_PAGE, total);

  return (
    <main className="pb-20">
      <ColdStartBanner />

      <div className="mx-auto max-w-5xl px-4 pt-8 sm:px-6 lg:px-8">
        <div className="mb-6">
          <Link
            to="/"
            className="inline-flex items-center gap-2 rounded-lg border border-[#262C3A] bg-[#151922]/90 px-3.5 py-2 text-xs font-medium text-[#CBD5E1] transition-colors hover:border-[#3B4459] hover:bg-[#1E2433] hover:text-white"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Volver al catálogo
          </Link>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#262C3A]/70 pb-6">
          <div className="flex items-center gap-4">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#D2B490] to-[#9E7E5C] text-sm font-bold text-[#151922]">
              {getUserInitials(activeUser?.userName, activeUser?.userId)}
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-3">
                <h1 className="text-2xl font-extrabold tracking-tight text-[#F8FAFC] sm:text-3xl">
                  Mis reseñas<span className="text-[#E50914]">.</span>
                </h1>
                <span className="rounded-full border border-[#262C3A] bg-[#151922] px-3 py-1 font-mono text-xs text-[#94A3B8]">
                  {total} {total === 1 ? 'reseña' : 'reseñas'}
                </span>
              </div>
              <p className="mt-1 text-sm text-[#94A3B8]">
                Valoraciones publicadas por{' '}
                <span className="font-semibold text-[#F8FAFC]">
                  {activeUser?.userName || 'Usuario'}
                </span>{' '}
                <span className="font-mono text-xs text-[#64748B]">
                  ({activeUser?.userId || '...'})
                </span>
              </p>
            </div>
          </div>
        </div>

        {error ? (
          <div className="mt-6 rounded-xl border border-[#E50914]/40 bg-[#E50914]/10 p-4 text-sm text-[#FCA5A5]">
            No pudimos cargar tus reseñas: {error.message}
          </div>
        ) : null}

        <div
          className={`mt-6 space-y-4 transition-opacity duration-200 ${
            loading && items.length > 0 ? 'opacity-60' : 'opacity-100'
          }`}
        >
          {loading && items.length === 0 ? (
            <div className="flex items-center justify-center gap-2 rounded-2xl border border-[#262C3A] bg-[#151922]/70 py-16 text-sm text-[#94A3B8]">
              <Loader2 className="h-5 w-5 animate-spin text-[#E50914]" />
              Cargando tus reseñas...
            </div>
          ) : items.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-[#262C3A] bg-[#151922]/70 px-6 py-16 text-center">
              <MessageSquare className="mb-3 h-8 w-8 text-[#64748B]" />
              <h2 className="text-base font-semibold text-[#F8FAFC]">
                Todavía no escribiste reseñas con este perfil
              </h2>
              <p className="mt-1 max-w-md text-sm text-[#94A3B8]">
                Abrí la ficha de cualquier película para puntuar y dejar tu opinión.
              </p>
              <Link
                to="/"
                className="mt-5 rounded-lg bg-[#E50914] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#F6121D]"
              >
                Explorar catálogo
              </Link>
            </div>
          ) : (
            items.map((item) => (
              <article
                key={item.id}
                className="flex flex-col gap-4 rounded-xl border border-[#262C3A] bg-[#151922] p-4 transition-colors hover:border-[#333C4F] sm:flex-row sm:p-5"
              >
                <Link to={`/movie/${item.movieId}`} className="w-20 shrink-0 self-start">
                  <MoviePoster
                    poster={item.moviePoster}
                    imdbId={item.movieImdbId}
                    title={item.movieTitle}
                    year={item.movieYear}
                    className="rounded-lg"
                  />
                </Link>

                <div className="flex min-w-0 flex-1 flex-col justify-between">
                  <div>
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <Link
                          to={`/movie/${item.movieId}`}
                          className="text-base font-bold text-[#F8FAFC] transition-colors hover:text-[#E50914]"
                        >
                          {item.movieTitle}
                        </Link>
                        {item.movieYear ? (
                          <span className="ml-2 font-mono text-xs text-[#64748B]">
                            ({item.movieYear})
                          </span>
                        ) : null}
                      </div>

                      <div className="text-right">
                        <StarRating readOnly value={item.rating} size="xs" />
                        {item.date ? (
                          <div className="mt-1 font-mono text-[11px] text-[#64748B]">
                            {formatReviewDate(item.date)}
                          </div>
                        ) : null}
                      </div>
                    </div>

                    {item.source === 'LLM_IMPUTED' ? (
                      <span
                        title="Esta reseña no tenía calificación en el dataset original; las estrellas fueron inferidas por Gemini a partir del texto."
                        className="mt-2 inline-flex items-center gap-1 rounded border border-[#8B5CF6]/40 bg-[#8B5CF6]/15 px-2 py-0.5 text-[10px] font-semibold tracking-wide text-[#C4B5FD]"
                      >
                        <Sparkles className="h-2.5 w-2.5" />
                        Puntaje inferido con IA
                      </span>
                    ) : null}

                    <p className="mt-3 text-sm leading-relaxed text-[#CBD5E1]">{item.comment}</p>
                  </div>

                  <div className="mt-3">
                    <Link
                      to={`/movie/${item.movieId}`}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[#E50914] transition-colors hover:text-[#F6121D]"
                    >
                      Ver película
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                  </div>
                </div>
              </article>
            ))
          )}
        </div>

        <Pagination
          page={page}
          totalPages={totalPages}
          onPageChange={(nextPage) => {
            setPage(nextPage);
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          summaryText={
            total > 0 ? `Mostrando ${startIdx}–${endIdx} de ${total} reseñas` : ''
          }
          className="mt-8"
        />
      </div>
    </main>
  );
}
