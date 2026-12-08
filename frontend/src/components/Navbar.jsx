import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery } from '@apollo/client';
import { ChevronDown, Search, SlidersHorizontal, X } from 'lucide-react';
import { GET_GENRES } from '../graphql/queries.js';
import UserSelector from './UserSelector.jsx';

export default function Navbar() {
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const inputRef = useRef(null);

  const urlSearch = location.pathname === '/' ? searchParams.get('q') || '' : '';
  const urlGenre = location.pathname === '/' ? searchParams.get('genre') || '' : '';

  const [inputValue, setInputValue] = useState(urlSearch);

  const { data: genresData } = useQuery(GET_GENRES, {
    fetchPolicy: 'cache-first',
  });
  const genres = genresData?.genres ?? [];

  useEffect(() => {
    setInputValue(urlSearch);
  }, [urlSearch]);

  useEffect(() => {
    function handleShortcut(event) {
      if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey) return;
      const tag = document.activeElement?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || document.activeElement?.isContentEditable) {
        return;
      }
      event.preventDefault();
      inputRef.current?.focus();
    }
    window.addEventListener('keydown', handleShortcut);
    return () => window.removeEventListener('keydown', handleShortcut);
  }, []);

  function updateCatalogFilters(nextQ, nextGenre) {
    const params = new URLSearchParams();
    if (nextQ && nextQ.trim()) params.set('q', nextQ.trim());
    if (nextGenre && nextGenre.trim()) params.set('genre', nextGenre.trim());
    const qs = params.toString();
    const shouldScroll = Boolean(qs);

    if (location.pathname !== '/') {
      navigate(qs ? `/?${qs}#catalog-section` : '/');
    } else if (shouldScroll) {
      navigate(`/?${qs}#catalog-section`, { replace: true });
    } else {
      setSearchParams(params, { replace: true });
    }
  }

  // Debounce de búsqueda en vivo para evitar consultas en cada pulsación.
  useEffect(() => {
    if (location.pathname !== '/') return undefined;
    if (inputValue.trim() === urlSearch.trim()) return undefined;

    const timer = window.setTimeout(() => {
      const params = new URLSearchParams(searchParams);
      if (inputValue.trim()) {
        params.set('q', inputValue.trim());
      } else {
        params.delete('q');
      }
      params.delete('page');
      params.delete('list');
      setSearchParams(params, { replace: true });
    }, 300);

    return () => window.clearTimeout(timer);
  }, [inputValue, location.pathname, searchParams, setSearchParams, urlSearch]);

  function handleSearchSubmit(event) {
    event.preventDefault();
    updateCatalogFilters(inputValue, urlGenre);
  }

  function handleGenreChange(event) {
    const nextGenre = event.target.value;
    updateCatalogFilters(inputValue, nextGenre);
  }

  return (
    <header className="sticky top-0 z-40 border-b border-[#262C3A]/80 bg-[#0B0D12]/95 backdrop-blur-md">
      <div className="mx-auto flex h-[72px] max-w-7xl items-center justify-between gap-3 px-4 sm:gap-5 sm:px-6 lg:px-8">
        <Link
          to="/"
          onClick={() => setInputValue('')}
          className="flex shrink-0 items-center gap-2 focus:outline-none"
          aria-label="DCIC-Flix 26 Inicio"
        >
          <span className="text-2xl font-extrabold tracking-tight text-[#E50914] sm:text-[26px]">
            DCIC-Flix
          </span>
          <span className="rounded border border-[#262C3A] bg-[#151922] px-1.5 py-0.5 font-mono text-xs font-bold leading-none text-[#F8FAFC]">
            26
          </span>
        </Link>

        <div className="flex flex-1 items-center justify-center gap-2.5 sm:gap-3">
          <form onSubmit={handleSearchSubmit} className="relative w-full max-w-md">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]" />
            <input
              ref={inputRef}
              type="text"
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              placeholder="¿Qué película estás buscando?"
              aria-label="Buscar películas por título"
              className="w-full rounded-lg border border-[#262C3A] bg-[#11151E] py-2.5 pl-10 pr-10 text-sm text-[#F8FAFC] placeholder-[#64748B] transition-colors focus:border-[#E50914]/80 focus:bg-[#151922] focus:outline-none"
            />
            {inputValue ? (
              <button
                type="button"
                onClick={() => {
                  setInputValue('');
                  updateCatalogFilters('', urlGenre);
                }}
                aria-label="Limpiar búsqueda"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-[#64748B] hover:text-[#F8FAFC]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            ) : (
              <kbd className="pointer-events-none absolute right-3 top-1/2 hidden -translate-y-1/2 rounded border border-[#262C3A] bg-[#151922] px-1.5 py-0.5 font-mono text-[11px] text-[#64748B] sm:inline-block">
                /
              </kbd>
            )}
          </form>

          <div className="relative hidden md:block">
            <SlidersHorizontal className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#94A3B8]" />
            <select
              value={urlGenre}
              onChange={handleGenreChange}
              aria-label="Filtrar catálogo por género"
              className="h-[42px] appearance-none rounded-lg border border-[#262C3A] bg-[#11151E] pl-9 pr-9 text-sm text-[#E2E8F0] transition-colors hover:border-[#3B4459] focus:border-[#E50914]/80 focus:outline-none"
            >
              <option value="">Todos los géneros</option>
              {genres.map((genre) => (
                <option key={genre} value={genre} className="bg-[#151922] text-[#F8FAFC]">
                  {genre}
                </option>
              ))}
            </select>
            <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#94A3B8]" />
          </div>
        </div>

        <div className="shrink-0">
          <UserSelector />
        </div>
      </div>
    </header>
  );
}
