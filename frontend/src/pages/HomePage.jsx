import { useEffect, useMemo, useRef } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { useQuery } from '@apollo/client';
import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  ChevronDown,
  Film,
  Lock,
  SearchX,
  X,
} from 'lucide-react';
import { GET_GENRES, GET_MOVIES, GET_RECOMMENDED_MOVIES } from '../graphql/queries.js';
import { useSystemStatus } from '../context/SystemStatusContext.jsx';
import { useUser } from '../context/UserContext.jsx';
import ColdStartBanner from '../components/ColdStartBanner.jsx';
import MovieCard from '../components/MovieCard.jsx';
import Pagination from '../components/Pagination.jsx';

const FEATURED_GENRES = ['Comedy', 'Drama', 'Sci-Fi', 'Action', 'Thriller', 'Adventure'];
const MOVIES_PER_PAGE = 20;
const SORT_OPTIONS = [
  { value: 'POPULARITY', label: 'Popularidad' },
  { value: 'RATING', label: 'Mejor puntuadas (IMDb)' },
  { value: 'YEAR_DESC', label: 'Más recientes' },
  { value: 'TITLE_ASC', label: 'Título (A–Z)' },
];
const VALID_SORT_VALUES = new Set(SORT_OPTIONS.map((o) => o.value));

function RecommendedSkeletonGrid({ locked = false, onExplore }) {
  return (
    <div className="relative">
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
        {Array.from({ length: 5 }, (_, idx) => (
          <div
            key={idx}
            className={`relative flex aspect-[2/3] flex-col justify-between overflow-hidden rounded-xl border border-[#262C3A]/80 bg-[#131722] p-4 ${
              locked ? '' : 'animate-pulse'
            }`}
          >
            <div className="h-5 w-24 rounded-md bg-[#1E2433]" />
            <div className="flex flex-1 items-center justify-center">
              <Film className="h-8 w-8 text-[#262C3A]" />
            </div>
            <div className="space-y-2">
              <div className="h-2.5 w-16 rounded bg-[#1E2433]" />
              <div className="h-4 w-4/5 rounded bg-[#1E2433]" />
              <div className="h-3 w-1/2 rounded bg-[#1E2433]" />
            </div>
          </div>
        ))}
      </div>

      {locked ? (
        <div className="absolute inset-0 z-20 flex items-center justify-center p-4">
          <div className="w-full max-w-xl rounded-2xl border border-[#262C3A] bg-[#10141D]/95 px-6 py-8 text-center shadow-2xl shadow-black/70 backdrop-blur-sm">
            <div className="mx-auto mb-4 flex h-11 w-11 items-center justify-center rounded-xl border border-[#F59E0B]/40 bg-[#292011] text-[#F59E0B]">
              <Lock className="h-5 w-5" />
            </div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#94A3B8]">
              Primero, una buena base
            </p>
            <h3 className="mt-2 text-xl font-bold leading-snug text-[#F8FAFC] sm:text-2xl">
              Esperando catálogo saneado para generar recomendaciones personalizadas
            </h3>
            <p className="mt-2 text-sm text-[#94A3B8]">
              Mientras tanto, tu próxima película puede estar en el catálogo.
            </p>
            <button
              type="button"
              onClick={onExplore}
              className="mt-5 inline-flex items-center gap-1.5 text-sm font-semibold text-[#F8FAFC] transition-colors hover:text-[#E50914]"
            >
              Explorar películas
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function CatalogSkeletonGrid() {
  return (
    <div className="grid grid-cols-2 gap-5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
      {Array.from({ length: 10 }, (_, idx) => (
        <div key={idx} className="animate-pulse space-y-2.5">
          <div className="aspect-[2/3] w-full rounded-xl border border-[#262C3A]/70 bg-[#151922]" />
          <div className="h-4 w-4/5 rounded bg-[#1E2433]" />
          <div className="h-3 w-1/2 rounded bg-[#1E2433]" />
        </div>
      ))}
    </div>
  );
}

export default function HomePage() {
  const { isReady, isColdStart } = useSystemStatus();
  const { activeUser, watchlist } = useUser();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const recScrollRef = useRef(null);
  const catalogRef = useRef(null);

  const search = searchParams.get('q') || '';
  const genre = searchParams.get('genre') || '';
  const rawSort = searchParams.get('sort') || 'POPULARITY';
  const sortBy = VALID_SORT_VALUES.has(rawSort) ? rawSort : 'POPULARITY';
  const page = Math.max(1, parseInt(searchParams.get('page') || '1', 10) || 1);
  const showWatchlist = searchParams.get('list') === 'watchlist';

  useEffect(() => {
    if (location.hash !== '#catalog-section') return undefined;
    const timer = window.setTimeout(() => {
      catalogRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
    return () => window.clearTimeout(timer);
  }, [location.hash, genre, search]);

  const { data: genresData } = useQuery(GET_GENRES, {
    fetchPolicy: 'cache-first',
  });

  const { quickGenres, otherGenres } = useMemo(() => {
    const available = genresData?.genres ?? [];
    const base =
      available.length > 0
        ? FEATURED_GENRES.filter((g) => available.includes(g))
        : FEATURED_GENRES.slice(0, 4);
    const primary = base.length > 0 ? base : available.slice(0, 6);
    const primarySet = new Set(primary);
    const rest = available.filter((g) => !primarySet.has(g));
    if (genre && !primarySet.has(genre) && !rest.includes(genre)) {
      rest.unshift(genre);
    }
    return { quickGenres: primary, otherGenres: rest };
  }, [genresData, genre]);

  const isOtherGenreSelected = !showWatchlist && Boolean(genre) && otherGenres.includes(genre);

  const {
    data: recData,
    loading: recLoading,
    error: recError,
  } = useQuery(GET_RECOMMENDED_MOVIES, {
    variables: {
      userId: activeUser?.userId || '',
      limit: 30,
    },
    skip: !isReady || !activeUser?.userId,
    fetchPolicy: 'cache-and-network',
  });

  const {
    data: moviesData,
    loading: moviesLoading,
    error: moviesError,
  } = useQuery(GET_MOVIES, {
    variables: {
      search: search || undefined,
      genre: genre || undefined,
      sortBy,
      page,
      limit: MOVIES_PER_PAGE,
    },
    skip: showWatchlist,
    fetchPolicy: 'cache-and-network',
  });

  const recommendedMovies = recData?.recommendedMovies ?? [];
  const catalogPage = moviesData?.movies;
  const catalogItems = catalogPage?.items ?? [];
  const catalogTotal = catalogPage?.total ?? 0;
  const catalogTotalPages = catalogPage?.totalPages ?? 1;

  const filteredWatchlist = useMemo(() => {
    if (!showWatchlist) return [];
    const q = search.trim().toLowerCase();
    return watchlist.filter((m) => {
      const matchSearch = !q || (m.title || '').toLowerCase().includes(q);
      const matchGenre = !genre || (m.genres || []).includes(genre);
      return matchSearch && matchGenre;
    });
  }, [showWatchlist, watchlist, search, genre]);

  function scrollRecommendations(direction) {
    if (!recScrollRef.current) return;
    const width = recScrollRef.current.clientWidth;
    recScrollRef.current.scrollBy({
      left: direction * Math.max(width * 0.75, 280),
      behavior: 'smooth',
    });
  }

  function updateParams(mutator) {
    const next = new URLSearchParams(searchParams);
    mutator(next);
    setSearchParams(next, { replace: false });
  }

  function handleSelectGenre(selectedGenre) {
    updateParams((params) => {
      params.delete('list');
      params.delete('page');
      if (selectedGenre) {
        params.set('genre', selectedGenre);
      } else {
        params.delete('genre');
      }
    });
  }

  function handleToggleWatchlistView() {
    updateParams((params) => {
      params.delete('page');
      if (showWatchlist) {
        params.delete('list');
      } else {
        params.set('list', 'watchlist');
      }
    });
  }

  function handleSortChange(nextSort) {
    updateParams((params) => {
      params.delete('page');
      if (nextSort === 'POPULARITY') {
        params.delete('sort');
      } else {
        params.set('sort', nextSort);
      }
    });
  }

  function handlePageChange(nextPage) {
    updateParams((params) => {
      if (nextPage <= 1) {
        params.delete('page');
      } else {
        params.set('page', String(nextPage));
      }
    });
    catalogRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function handleClearFilters() {
    setSearchParams({}, { replace: false });
  }

  const startItem = catalogTotal === 0 ? 0 : (page - 1) * MOVIES_PER_PAGE + 1;
  const endItem = Math.min(page * MOVIES_PER_PAGE, catalogTotal);

  return (
    <main className="pb-20">
      <ColdStartBanner />

      <section className="relative overflow-hidden border-b border-[#262C3A]/60 bg-gradient-to-b from-[#0E1320]/70 via-[#0B0D12] to-[#0B0D12] pb-10 pt-8 sm:pt-10">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-[#94A3B8]">
                <span className="h-2 w-2 rounded-[2px] bg-[#E50914]" />
                <span>Buenas historias. A tu manera.</span>
              </div>
              <h1 className="mt-2.5 text-3xl font-extrabold tracking-tight text-[#F8FAFC] sm:text-4xl">
                Recomendadas para vos<span className="text-[#E50914]">.</span>
              </h1>
              <p className="mt-1.5 text-sm text-[#94A3B8]">
                {activeUser ? (
                  <>
                    Basado en el historial de{' '}
                    <span className="font-semibold text-[#F8FAFC]">{activeUser.userName}</span>{' '}
                    <span className="font-mono text-xs text-[#64748B]">({activeUser.userId})</span>
                  </>
                ) : (
                  'Seleccioná un perfil en la barra superior para personalizar tus sugerencias'
                )}
              </p>
            </div>

            <div className="flex items-center gap-2.5 self-start sm:self-end">
              {isColdStart ? (
                <div className="inline-flex items-center gap-2 rounded-lg border border-[#F59E0B]/30 bg-[#1A1610] px-3.5 py-2 text-xs font-medium text-[#CBD5E1]">
                  <Lock className="h-3.5 w-3.5 text-[#E50914]" />
                  <span>Personalización en espera</span>
                </div>
              ) : isReady && recommendedMovies.length > 5 ? (
                <div className="hidden items-center gap-1.5 sm:flex">
                  <button
                    type="button"
                    onClick={() => scrollRecommendations(-1)}
                    aria-label="Ver recomendaciones anteriores"
                    className="flex h-9 w-9 items-center justify-center rounded-full border border-[#262C3A] bg-[#151922] text-[#94A3B8] transition-colors hover:bg-[#1E2433] hover:text-[#F8FAFC]"
                  >
                    <ArrowLeft className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => scrollRecommendations(1)}
                    aria-label="Ver más recomendaciones"
                    className="flex h-9 w-9 items-center justify-center rounded-full border border-[#262C3A] bg-[#151922] text-[#94A3B8] transition-colors hover:bg-[#1E2433] hover:text-[#F8FAFC]"
                  >
                    <ArrowRight className="h-4 w-4" />
                  </button>
                </div>
              ) : null}
            </div>
          </div>

          <div className="mt-6">
            {isColdStart ? (
              <RecommendedSkeletonGrid
                locked
                onExplore={() =>
                  catalogRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                }
              />
            ) : !isReady || (recLoading && recommendedMovies.length === 0) ? (
              <RecommendedSkeletonGrid />
            ) : recError && recommendedMovies.length === 0 ? (
              <div className="rounded-xl border border-[#262C3A] bg-[#151922] p-6 text-center text-sm text-[#94A3B8]">
                No pudimos cargar las recomendaciones personalizadas en este momento. Podés seguir
                explorando el catálogo completo abajo.
              </div>
            ) : recommendedMovies.length === 0 ? (
              <div className="rounded-xl border border-[#262C3A] bg-[#151922] p-6 text-center text-sm text-[#94A3B8]">
                Aún no hay recomendaciones disponibles para este perfil. Explorá el catálogo para
                descubrir títulos destacados.
              </div>
            ) : (
              <div
                ref={recScrollRef}
                className="no-scrollbar flex snap-x snap-mandatory gap-4 overflow-x-auto pb-2"
              >
                {recommendedMovies.map((movie, index) => (
                  <div
                    key={movie.id}
                    className="w-[70%] shrink-0 snap-start sm:w-[44%] md:w-[30%] lg:w-[calc((100%-64px)/5)]"
                  >
                    <MovieCard movie={movie} variant="recommended" rank={index + 1} />
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="mt-6 flex items-center justify-between text-[11px] text-[#64748B]">
            <span className="inline-flex items-center gap-2">
              <span className="h-1.5 w-1.5 rounded-full bg-[#E50914]" />
              El buen cine siempre te encuentra.
            </span>
            <span className="hidden uppercase tracking-[0.2em] sm:inline">
              Cine que conecta con vos
            </span>
          </div>
        </div>
      </section>

      <section
        id="catalog-section"
        ref={catalogRef}
        className="mx-auto max-w-7xl scroll-mt-24 px-4 pt-10 sm:px-6 lg:px-8"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-2xl font-extrabold tracking-tight text-[#F8FAFC] sm:text-3xl">
              {showWatchlist ? 'Mi lista' : 'Explorar catálogo'}
            </h2>
            <span className="rounded-full border border-[#262C3A] bg-[#151922] px-3 py-1 font-mono text-xs text-[#94A3B8]">
              {showWatchlist
                ? `${filteredWatchlist.length} ${
                    filteredWatchlist.length === 1 ? 'película' : 'películas'
                  }`
                : `${catalogTotal.toLocaleString('es-AR')} películas`}
            </span>
          </div>

          {!showWatchlist ? (
            <div className="flex items-center gap-2 text-xs text-[#94A3B8]">
              <label htmlFor="catalog-sort">Ordenar por:</label>
              <div className="relative">
                <select
                  id="catalog-sort"
                  value={sortBy}
                  onChange={(e) => handleSortChange(e.target.value)}
                  className="appearance-none rounded-lg border border-[#262C3A] bg-[#151922] py-1.5 pl-3 pr-8 text-xs font-medium text-[#F8FAFC] transition-colors hover:border-[#3B4459] focus:border-[#E50914]/80 focus:outline-none"
                >
                  {SORT_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value} className="bg-[#151922]">
                      {opt.label}
                    </option>
                  ))}
                </select>
                <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#94A3B8]" />
              </div>
            </div>
          ) : null}
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => handleSelectGenre('')}
              className={`inline-flex items-center gap-2 rounded-lg border px-3.5 py-2 text-xs font-semibold transition-colors ${
                !genre && !showWatchlist
                  ? 'border-[#E50914] bg-[#E50914] text-white'
                  : 'border-[#262C3A] bg-[#151922] text-[#CBD5E1] hover:bg-[#1E2433]'
              }`}
            >
              <Film className="h-3.5 w-3.5" />
              Todas las películas
            </button>

            {quickGenres.map((itemGenre) => {
              const isSelected = !showWatchlist && genre === itemGenre;
              return (
                <button
                  key={itemGenre}
                  type="button"
                  onClick={() => handleSelectGenre(isSelected ? '' : itemGenre)}
                  className={`rounded-lg border px-3.5 py-2 text-xs font-medium transition-colors ${
                    isSelected
                      ? 'border-[#E50914] bg-[#E50914]/15 text-[#F8FAFC]'
                      : 'border-[#262C3A] bg-[#151922] text-[#94A3B8] hover:bg-[#1E2433] hover:text-[#F8FAFC]'
                  }`}
                >
                  {itemGenre}
                </button>
              );
            })}

            {otherGenres.length > 0 ? (
              <div className="relative">
                <select
                  value={isOtherGenreSelected ? genre : ''}
                  onChange={(e) => handleSelectGenre(e.target.value)}
                  aria-label="Seleccionar otros géneros"
                  className={`cursor-pointer appearance-none rounded-lg border py-2 pl-3.5 pr-8 text-xs font-medium transition-colors focus:outline-none ${
                    isOtherGenreSelected
                      ? 'border-[#E50914] bg-[#E50914]/15 text-[#F8FAFC]'
                      : 'border-[#262C3A] bg-[#151922] text-[#94A3B8] hover:bg-[#1E2433] hover:text-[#F8FAFC]'
                  }`}
                >
                  <option value="" className="bg-[#151922] text-[#94A3B8]">
                    Otros géneros
                  </option>
                  {otherGenres.map((itemGenre) => (
                    <option
                      key={itemGenre}
                      value={itemGenre}
                      className="bg-[#151922] text-[#F8FAFC]"
                    >
                      {itemGenre}
                    </option>
                  ))}
                </select>
                <ChevronDown
                  className={`pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 ${
                    isOtherGenreSelected ? 'text-[#F8FAFC]' : 'text-[#94A3B8]'
                  }`}
                />
              </div>
            ) : null}
          </div>

          <button
            type="button"
            onClick={handleToggleWatchlistView}
            className={`inline-flex items-center gap-2 rounded-lg border px-3.5 py-2 text-xs font-medium transition-colors ${
              showWatchlist
                ? 'border-[#E50914] bg-[#E50914] text-white'
                : 'border-transparent text-[#94A3B8] hover:border-[#262C3A] hover:bg-[#151922] hover:text-[#F8FAFC]'
            }`}
          >
            <Bookmark className="h-3.5 w-3.5" />
            <span>Mi lista</span>
            {watchlist.length > 0 ? (
              <span
                className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] ${
                  showWatchlist ? 'bg-black/25 text-white' : 'bg-[#262C3A] text-[#CBD5E1]'
                }`}
              >
                {watchlist.length}
              </span>
            ) : null}
          </button>
        </div>

        {search ? (
          <div className="mt-4 flex items-center gap-2 text-xs text-[#94A3B8]">
            <span>
              Resultados para <strong className="text-[#F8FAFC]">"{search}"</strong>
              {genre ? (
                <>
                  {' '}
                  en <strong className="text-[#F8FAFC]">{genre}</strong>
                </>
              ) : null}
            </span>
            <button
              type="button"
              onClick={handleClearFilters}
              className="inline-flex items-center gap-1 rounded border border-[#262C3A] bg-[#151922] px-2 py-0.5 text-[11px] text-[#CBD5E1] hover:bg-[#1E2433]"
            >
              <X className="h-3 w-3" />
              Limpiar filtros
            </button>
          </div>
        ) : null}

        <div className="mt-6">
          {showWatchlist ? (
            filteredWatchlist.length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-2xl border border-[#262C3A] bg-[#151922]/70 px-6 py-16 text-center">
                <Bookmark className="mb-3 h-8 w-8 text-[#64748B]" />
                <h3 className="text-base font-semibold text-[#F8FAFC]">
                  Tu lista está vacía
                </h3>
                <p className="mt-1 max-w-md text-sm text-[#94A3B8]">
                  Abrí la ficha de cualquier película y hacé clic en "+ Agregar a mi lista" para
                  guardarla en tu perfil activo.
                </p>
                <button
                  type="button"
                  onClick={() => handleSelectGenre('')}
                  className="mt-5 rounded-lg bg-[#E50914] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#F6121D]"
                >
                  Explorar catálogo
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
                {filteredWatchlist.map((movie) => (
                  <MovieCard key={movie.id} movie={movie} variant="catalog" />
                ))}
              </div>
            )
          ) : moviesLoading && catalogItems.length === 0 ? (
            <CatalogSkeletonGrid />
          ) : moviesError && catalogItems.length === 0 ? (
            <div className="rounded-2xl border border-[#E50914]/30 bg-[#151922] p-8 text-center">
              <p className="text-sm font-semibold text-[#F8FAFC]">
                Error al consultar el catálogo en el API Gateway GraphQL
              </p>
              <p className="mt-1 text-xs text-[#94A3B8]">{moviesError.message}</p>
            </div>
          ) : catalogItems.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-[#262C3A] bg-[#151922]/70 px-6 py-16 text-center">
              <SearchX className="mb-3 h-8 w-8 text-[#64748B]" />
              <h3 className="text-base font-semibold text-[#F8FAFC]">
                No encontramos películas con esos filtros
              </h3>
              <p className="mt-1 text-sm text-[#94A3B8]">
                Probá con otro término de búsqueda o limpiá el filtro de género.
              </p>
              <button
                type="button"
                onClick={handleClearFilters}
                className="mt-5 rounded-lg bg-[#E50914] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#F6121D]"
              >
                Ver todo el catálogo
              </button>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
                {catalogItems.map((movie) => (
                  <MovieCard key={movie.id} movie={movie} variant="catalog" />
                ))}
              </div>

              <Pagination
                page={page}
                totalPages={catalogTotalPages}
                onPageChange={handlePageChange}
                summaryText={`Mostrando ${startItem.toLocaleString('es-AR')}–${endItem.toLocaleString('es-AR')} de ${catalogTotal.toLocaleString('es-AR')} películas`}
                className="mt-10 border-t border-[#262C3A]/70 pt-6"
              />
            </>
          )}
        </div>
      </section>
    </main>
  );
}
