import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useLazyQuery, useQuery } from '@apollo/client';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Film,
  Lock,
  Sparkles,
} from 'lucide-react';
import {
  GET_MOVIE_DETAIL,
  GET_MOVIE_REVIEWS,
  TRANSLATE_MOVIE,
} from '../graphql/queries.js';
import { useSystemStatus } from '../context/SystemStatusContext.jsx';
import { useUser } from '../context/UserContext.jsx';
import ColdStartBanner from '../components/ColdStartBanner.jsx';
import MovieCard from '../components/MovieCard.jsx';
import MovieHero from '../components/movie/MovieHero.jsx';
import MovieReviewsSection from '../components/movie/MovieReviewsSection.jsx';
import TranslationControls from '../components/movie/TranslationControls.jsx';

const REVIEWS_PER_PAGE = 10;

export default function MovieDetailPage() {
  const { id } = useParams();
  const { isReady, isColdStart } = useSystemStatus();
  const { activeUser, isInWatchlist, toggleWatchlist } = useUser();

  const [reviewsPage, setReviewsPage] = useState(1);
  const [plotMode, setPlotMode] = useState('fullplot');
  const [targetLang, setTargetLang] = useState('es');
  const [translationsByLang, setTranslationsByLang] = useState({});
  const [activeTranslatedLang, setActiveTranslatedLang] = useState(null);
  const [translationError, setTranslationError] = useState('');

  const similarScrollRef = useRef(null);
  const reviewFormRef = useRef(null);

  useEffect(() => {
    setReviewsPage(1);
    setTranslationsByLang({});
    setActiveTranslatedLang(null);
    setTranslationError('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [id]);

  const { data, loading, error } = useQuery(GET_MOVIE_DETAIL, {
    variables: { id, similarLimit: 10 },
    fetchPolicy: 'cache-and-network',
  });

  // Consulta paginada separada para evitar remontar la ficha al cambiar página.
  const {
    data: reviewsData,
    previousData: prevReviewsData,
    loading: reviewsLoading,
    refetch: refetchReviews,
  } = useQuery(GET_MOVIE_REVIEWS, {
    variables: {
      id,
      page: reviewsPage,
      limit: REVIEWS_PER_PAGE,
      prioritizeUserId: activeUser?.userId || undefined,
    },
    fetchPolicy: 'cache-and-network',
  });

  const movie = data?.movie ?? null;
  const activeReviewsMovie =
    reviewsData?.movie?.id === id
      ? reviewsData.movie
      : prevReviewsData?.movie?.id === id
        ? prevReviewsData.movie
        : null;

  useEffect(() => {
    if (!movie) return;
    setPlotMode(movie.fullplot ? 'fullplot' : 'plot');
  }, [movie?.id, movie?.fullplot]);

  const [runTranslate, { loading: translating }] = useLazyQuery(TRANSLATE_MOVIE, {
    fetchPolicy: 'network-only',
  });

  const activeTranslation = activeTranslatedLang
    ? translationsByLang[activeTranslatedLang] || null
    : null;

  const translatedReviewMap = useMemo(() => {
    const map = new Map();
    if (activeTranslation?.reviewsById) {
      for (const [revId, translatedComment] of Object.entries(activeTranslation.reviewsById)) {
        map.set(revId, translatedComment);
      }
    }
    return map;
  }, [activeTranslation]);

  const fetchTranslationForPage = useCallback(
    async (langCode, pageNum) => {
      if (!movie?.id) return;
      setTranslationError('');

      try {
        const result = await runTranslate({
          variables: {
            movieId: movie.id,
            targetLang: langCode,
            reviewsPage: pageNum,
            reviewsLimit: REVIEWS_PER_PAGE,
            prioritizeUserId: activeUser?.userId || undefined,
          },
        });
        if (result.error) throw result.error;

        const translated = result.data?.translateMovie;
        if (!translated) {
          throw new Error('No se recibió respuesta del servicio de traducción.');
        }

        setTranslationsByLang((prev) => {
          const existing = prev[langCode] || {
            originalTitle: translated.originalTitle,
            plot: translated.plot,
            fullplot: translated.fullplot,
            reviewsById: {},
            translatedPages: [],
          };
          const nextReviewsById = { ...existing.reviewsById };
          for (const item of translated.reviews || []) {
            nextReviewsById[item.id] = item.comment;
          }
          const nextPages = existing.translatedPages.includes(pageNum)
            ? existing.translatedPages
            : [...existing.translatedPages, pageNum];

          return {
            ...prev,
            [langCode]: {
              originalTitle: existing.originalTitle || translated.originalTitle,
              plot: existing.plot || translated.plot,
              fullplot: existing.fullplot || translated.fullplot,
              reviewsById: nextReviewsById,
              translatedPages: nextPages,
            },
          };
        });
        setActiveTranslatedLang(langCode);
      } catch (err) {
        setTranslationError(
          err?.message ||
            'El servicio de traducción con IA no está disponible en este momento. Se mantiene el texto original.'
        );
      }
    },
    [movie?.id, activeUser?.userId, runTranslate]
  );

  async function handleTranslate(langCode = targetLang) {
    if (!movie?.id) return;
    const cached = translationsByLang[langCode];
    if (cached && cached.translatedPages.includes(reviewsPage)) {
      setActiveTranslatedLang(langCode);
      setTranslationError('');
      return;
    }
    await fetchTranslationForPage(langCode, reviewsPage);
  }

  // Traduce automáticamente páginas de reseñas no cacheadas si la traducción sigue activa.
  useEffect(() => {
    if (!activeTranslatedLang || !movie?.id) return;
    const cached = translationsByLang[activeTranslatedLang];
    if (cached && cached.translatedPages.includes(reviewsPage)) return;
    fetchTranslationForPage(activeTranslatedLang, reviewsPage);
  }, [activeTranslatedLang, reviewsPage, movie?.id, translationsByLang, fetchTranslationForPage]);

  function handleLanguageChange(nextLang) {
    setTargetLang(nextLang);
    if (activeTranslatedLang) {
      handleTranslate(nextLang);
    }
  }

  function handleResetTranslation() {
    setActiveTranslatedLang(null);
    setTranslationError('');
  }

  function scrollSimilar(direction) {
    if (!similarScrollRef.current) return;
    const width = similarScrollRef.current.clientWidth;
    similarScrollRef.current.scrollBy({
      left: direction * Math.max(width * 0.75, 280),
      behavior: 'smooth',
    });
  }

  if (loading && !movie) {
    return (
      <main className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
        <div className="animate-pulse space-y-8">
          <div className="h-4 w-48 rounded bg-[#1E2433]" />
          <div className="flex flex-col gap-8 md:flex-row">
            <div className="aspect-[2/3] w-60 shrink-0 rounded-xl bg-[#151922]" />
            <div className="flex-1 space-y-4">
              <div className="h-10 w-2/3 rounded bg-[#1E2433]" />
              <div className="h-5 w-1/3 rounded bg-[#1E2433]" />
              <div className="h-24 w-full rounded-xl bg-[#151922]" />
            </div>
          </div>
        </div>
      </main>
    );
  }

  if (!loading && (!movie || error?.message?.includes('not found'))) {
    return (
      <main className="mx-auto flex min-h-[70vh] max-w-3xl flex-col items-center justify-center px-4 py-16 text-center">
        <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-[#262C3A] bg-[#151922] text-[#64748B]">
          <Film className="h-7 w-7" />
        </div>
        <h1 className="text-2xl font-extrabold text-[#F8FAFC]">Película no encontrada</h1>
        <p className="mt-2 max-w-md text-sm text-[#94A3B8]">
          El identificador solicitado no existe en el catálogo o no es válido.
        </p>
        <Link
          to="/"
          className="mt-6 inline-flex items-center gap-2 rounded-lg bg-[#E50914] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#F6121D]"
        >
          <ArrowLeft className="h-4 w-4" />
          Volver al catálogo
        </Link>
      </main>
    );
  }

  if (!movie) return null;

  const hasBothPlots = Boolean(movie.plot && movie.fullplot && movie.plot !== movie.fullplot);
  const displayedPlot = activeTranslation
    ? plotMode === 'fullplot'
      ? activeTranslation.fullplot || activeTranslation.plot || movie.fullplot || movie.plot
      : activeTranslation.plot || activeTranslation.fullplot || movie.plot || movie.fullplot
    : plotMode === 'fullplot'
      ? movie.fullplot || movie.plot
      : movie.plot || movie.fullplot;

  const reviewsPageData = activeReviewsMovie?.reviews;
  const reviewsList = reviewsPageData?.items ?? [];
  const reviewsTotal = reviewsPageData?.total ?? 0;
  const reviewsTotalPages = reviewsPageData?.totalPages ?? 1;
  const communityRating = activeReviewsMovie?.communityRating ?? movie.communityRating;
  const similarMovies = movie.similarMovies ?? [];

  return (
    <main className="pb-20">
      <ColdStartBanner />

      <MovieHero
        movie={movie}
        originalTitle={activeTranslation?.originalTitle}
        saved={isInWatchlist(movie.id)}
        isReady={isReady}
        onToggleWatchlist={() => {
          if (isReady) toggleWatchlist(movie);
        }}
        onScrollToReviews={() =>
          reviewFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
        }
      />

      <section className="mx-auto mt-10 max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="rounded-2xl border border-[#262C3A] bg-[#151922]/90 p-6 sm:p-7">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-3">
              <h2 className="text-xl font-bold text-[#F8FAFC]">Sinopsis</h2>

              {hasBothPlots ? (
                <div className="inline-flex rounded-lg border border-[#262C3A] bg-[#0B0D12] p-0.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setPlotMode('plot')}
                    className={`rounded-md px-3 py-1 font-medium transition-colors ${
                      plotMode === 'plot'
                        ? 'bg-[#1E2433] text-[#F8FAFC]'
                        : 'text-[#64748B] hover:text-[#CBD5E1]'
                    }`}
                  >
                    Resumen
                  </button>
                  <button
                    type="button"
                    onClick={() => setPlotMode('fullplot')}
                    className={`rounded-md px-3 py-1 font-medium transition-colors ${
                      plotMode === 'fullplot'
                        ? 'bg-[#1E2433] text-[#F8FAFC]'
                        : 'text-[#64748B] hover:text-[#CBD5E1]'
                    }`}
                  >
                    Completa
                  </button>
                </div>
              ) : null}

              {activeTranslation ? (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[#8B5CF6]/40 bg-[#8B5CF6]/15 px-2.5 py-0.5 text-[11px] font-semibold text-[#C4B5FD]">
                  <Sparkles className="h-3 w-3" />
                  Traducido con IA ({activeTranslatedLang.toUpperCase()})
                </span>
              ) : null}
            </div>

            <TranslationControls
              targetLang={targetLang}
              isTranslated={Boolean(activeTranslation)}
              translating={translating}
              onTranslate={handleTranslate}
              onReset={handleResetTranslation}
              onLanguageChange={handleLanguageChange}
            />
          </div>

          {translationError ? (
            <div className="mt-4 flex items-start gap-2.5 rounded-lg border border-[#F59E0B]/40 bg-[#292011] px-4 py-3 text-xs text-[#FDE68A]">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#F59E0B]" />
              <span>{translationError}</span>
            </div>
          ) : null}

          <p className="mt-4 text-sm leading-relaxed text-[#CBD5E1] sm:text-[15px]">
            {displayedPlot || 'Sinopsis no disponible para esta película.'}
          </p>

          <div className="mt-4 flex flex-wrap items-center gap-3 text-xs text-[#64748B]">
            <span>• Idioma original: {movie.languages?.[0] || 'English'}</span>
            {activeTranslation ? (
              <span>
                • Título original preservado:{' '}
                <strong className="text-[#94A3B8]">{activeTranslation.originalTitle}</strong>
              </span>
            ) : (
              <span>• La traducción también traduce las reseñas de la comunidad</span>
            )}
          </div>
        </div>
      </section>

      <section className="mx-auto mt-12 max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2 className="text-2xl font-extrabold tracking-tight text-[#F8FAFC]">
              Películas similares<span className="text-[#E50914]">.</span>
            </h2>
            <p className="mt-1 text-xs text-[#94A3B8]">
              Seleccionadas por afinidad temática, género, dirección y reparto.
            </p>
          </div>

          {isReady && similarMovies.length > 5 ? (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => scrollSimilar(-1)}
                aria-label="Anteriores películas similares"
                className="flex h-8 w-8 items-center justify-center rounded-full border border-[#262C3A] bg-[#151922] text-[#94A3B8] transition-colors hover:bg-[#1E2433] hover:text-white"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => scrollSimilar(1)}
                aria-label="Más películas similares"
                className="flex h-8 w-8 items-center justify-center rounded-full border border-[#262C3A] bg-[#151922] text-[#94A3B8] transition-colors hover:bg-[#1E2433] hover:text-white"
              >
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : null}
        </div>

        <div className="mt-5">
          {isColdStart ? (
            <div className="flex items-center gap-4 rounded-xl border border-[#262C3A] bg-[#151922]/80 px-5 py-6">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#F59E0B]/40 bg-[#292011] text-[#F59E0B]">
                <Lock className="h-4 w-4" />
              </div>
              <div>
                <p className="text-sm font-semibold text-[#F8FAFC]">
                  Películas similares en preparación
                </p>
                <p className="mt-0.5 text-xs text-[#94A3B8]">
                  Se habilitarán automáticamente cuando finalice la curación e indexación del catálogo.
                </p>
              </div>
            </div>
          ) : !isReady ? (
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
              {Array.from({ length: 5 }, (_, idx) => (
                <div
                  key={idx}
                  className="aspect-[2/3] animate-pulse rounded-xl border border-[#262C3A]/70 bg-[#151922]"
                />
              ))}
            </div>
          ) : similarMovies.length === 0 ? (
            <div className="rounded-xl border border-[#262C3A] bg-[#151922]/70 px-5 py-6 text-sm text-[#94A3B8]">
              No se encontraron títulos similares indexados para esta película.
            </div>
          ) : (
            <div
              ref={similarScrollRef}
              className="no-scrollbar flex snap-x snap-mandatory gap-4 overflow-x-auto pb-2"
            >
              {similarMovies.map((sim) => (
                <div
                  key={sim.id}
                  className="w-[62%] shrink-0 snap-start sm:w-[38%] md:w-[27%] lg:w-[calc((100%-64px)/5)]"
                >
                  <MovieCard movie={sim} variant="similar" />
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      <MovieReviewsSection
        movieId={movie.id}
        sectionRef={reviewFormRef}
        activeUser={activeUser}
        isReady={isReady}
        isColdStart={isColdStart}
        communityRating={communityRating}
        reviewsList={reviewsList}
        reviewsTotal={reviewsTotal}
        reviewsPage={reviewsPage}
        reviewsTotalPages={reviewsTotalPages}
        reviewsPerPage={REVIEWS_PER_PAGE}
        reviewsLoading={reviewsLoading}
        onPageChange={setReviewsPage}
        onAfterSubmit={() => refetchReviews().catch(() => {})}
        activeTranslatedLang={activeTranslatedLang}
        translatedReviewMap={translatedReviewMap}
        targetLang={targetLang}
        translating={translating}
        translationError={translationError}
        onTranslate={handleTranslate}
        onResetTranslation={handleResetTranslation}
        onLanguageChange={handleLanguageChange}
      />
    </main>
  );
}
