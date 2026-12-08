import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@apollo/client';
import {
  ArrowLeft,
  ArrowLeftRight,
  Bookmark,
  Check,
  ChevronDown,
  ChevronRight,
  Loader2,
  MessageSquare,
  Search,
  User,
} from 'lucide-react';
import { GET_USERS } from '../graphql/queries.js';
import { getUserInitials, useUser } from '../context/UserContext.jsx';

export default function UserSelector() {
  const navigate = useNavigate();
  const { activeUser, setActiveUser, initialUsers, watchlist } = useUser();
  const [open, setOpen] = useState(false);
  const [view, setView] = useState('menu');
  const [searchTerm, setSearchTerm] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const containerRef = useRef(null);
  const inputRef = useRef(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchTerm.trim());
    }, 220);
    return () => window.clearTimeout(timer);
  }, [searchTerm]);

  useEffect(() => {
    if (open && view === 'switch') {
      window.setTimeout(() => inputRef.current?.focus(), 40);
    }
    if (!open) {
      setView('menu');
      setSearchTerm('');
      setDebouncedSearch('');
    }
  }, [open, view]);

  useEffect(() => {
    function handleOutside(event) {
      if (containerRef.current && !containerRef.current.contains(event.target)) {
        setOpen(false);
      }
    }
    function handleKey(event) {
      if (event.key === 'Escape') setOpen(false);
    }
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, []);

  const isSwitching = open && view === 'switch';
  const { data, loading } = useQuery(GET_USERS, {
    variables: { search: debouncedSearch || undefined, limit: 50 },
    skip: !isSwitching,
    fetchPolicy: 'cache-first',
  });

  const usersList = isSwitching
    ? data?.users ?? (debouncedSearch ? [] : initialUsers)
    : initialUsers;
  const initials = getUserInitials(activeUser?.userName, activeUser?.userId);

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-haspopup="menu"
        className="flex items-center gap-2.5 rounded-full py-1 pl-1 pr-2 transition-colors hover:bg-[#151922] focus:outline-none focus:ring-2 focus:ring-[#262C3A]"
      >
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#D2B490] to-[#9E7E5C] text-xs font-bold tracking-wide text-[#151922] shadow-inner">
          {activeUser ? initials : <User className="h-4 w-4" />}
        </div>
        <div className="hidden text-left sm:block">
          <div className="font-mono text-[11px] leading-tight text-[#94A3B8]">
            {activeUser?.userId || 'Cargando...'}
          </div>
          <div className="max-w-[130px] truncate text-sm font-semibold leading-tight text-[#F8FAFC]">
            {activeUser?.userName || 'Seleccionar perfil'}
          </div>
        </div>
        <ChevronDown
          className={`h-4 w-4 text-[#94A3B8] transition-transform ${open ? 'rotate-180' : ''}`}
        />
      </button>

      {open ? (
        <div className="absolute right-0 z-50 mt-2 w-80 overflow-hidden rounded-xl border border-[#262C3A] bg-[#151922] shadow-2xl shadow-black/60">
          {view === 'menu' ? (
            <>
              <div className="flex items-center gap-3 border-b border-[#262C3A] px-4 py-3.5">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#D2B490] to-[#9E7E5C] text-xs font-bold text-[#151922]">
                  {activeUser ? initials : <User className="h-4 w-4" />}
                </div>
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-[#F8FAFC]">
                    {activeUser?.userName || 'Sin perfil'}
                  </p>
                  <p className="font-mono text-xs text-[#94A3B8]">
                    {activeUser?.userId || '...'}
                  </p>
                </div>
              </div>

              <div className="p-1.5" role="menu">
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setOpen(false);
                    navigate('/?list=watchlist#catalog-section');
                  }}
                  className="flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-left text-sm font-medium text-[#F8FAFC] transition-colors hover:bg-[#1E2433]"
                >
                  <span className="inline-flex items-center gap-2.5">
                    <Bookmark className="h-4 w-4 text-[#94A3B8]" />
                    <span>Mi lista</span>
                  </span>
                  {watchlist.length > 0 ? (
                    <span className="rounded-full bg-[#262C3A] px-2 py-0.5 font-mono text-[11px] text-[#CBD5E1]">
                      {watchlist.length}
                    </span>
                  ) : null}
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setOpen(false);
                    navigate('/my-reviews');
                  }}
                  className="flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-left text-sm font-medium text-[#F8FAFC] transition-colors hover:bg-[#1E2433]"
                >
                  <span className="inline-flex items-center gap-2.5">
                    <MessageSquare className="h-4 w-4 text-[#94A3B8]" />
                    <span>Mis reseñas</span>
                  </span>
                </button>

                <div className="my-1.5 border-t border-[#262C3A]" />

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => setView('switch')}
                  className="flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-left text-sm font-medium text-[#F8FAFC] transition-colors hover:bg-[#1E2433]"
                >
                  <span className="inline-flex items-center gap-2.5">
                    <ArrowLeftRight className="h-4 w-4 text-[#E50914]" />
                    <span>Cambiar usuario</span>
                  </span>
                  <ChevronRight className="h-4 w-4 text-[#64748B]" />
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="border-b border-[#262C3A] p-3">
                <div className="mb-2.5 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setView('menu');
                      setSearchTerm('');
                      setDebouncedSearch('');
                    }}
                    className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-medium text-[#94A3B8] transition-colors hover:bg-[#1E2433] hover:text-[#F8FAFC]"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    Volver
                  </button>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-[#94A3B8]">
                    usr_0001 – usr_2000
                  </p>
                </div>
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#64748B]" />
                  <input
                    ref={inputRef}
                    type="text"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder="Buscar por nombre o usr_0937..."
                    className="w-full rounded-lg border border-[#262C3A] bg-[#0B0D12] py-2 pl-9 pr-3 text-xs text-[#F8FAFC] placeholder-[#64748B] focus:border-[#E50914] focus:outline-none"
                  />
                </div>
              </div>

              <div className="max-h-72 overflow-y-auto p-1.5" role="listbox">
                {loading && usersList.length === 0 ? (
                  <div className="flex items-center justify-center gap-2 py-6 text-xs text-[#94A3B8]">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Buscando perfiles...
                  </div>
                ) : usersList.length === 0 ? (
                  <div className="py-6 text-center text-xs text-[#64748B]">
                    No se encontraron usuarios para "{searchTerm}"
                  </div>
                ) : (
                  usersList.map((user) => {
                    const isSelected = activeUser?.userId === user.userId;
                    return (
                      <button
                        key={user.userId}
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        onClick={() => {
                          setActiveUser(user);
                          setOpen(false);
                        }}
                        className={`flex w-full items-center justify-between gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors ${
                          isSelected
                            ? 'bg-[#E50914]/15 text-[#F8FAFC]'
                            : 'text-[#F8FAFC] hover:bg-[#1E2433]'
                        }`}
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <div
                            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${
                              isSelected
                                ? 'bg-[#E50914] text-white'
                                : 'bg-[#262C3A] text-[#CBD5E1]'
                            }`}
                          >
                            {getUserInitials(user.userName, user.userId)}
                          </div>
                          <div className="min-w-0">
                            <div className="truncate text-xs font-semibold text-[#F8FAFC]">
                              {user.userName}
                            </div>
                            <div className="font-mono text-[11px] text-[#94A3B8]">
                              {user.userId}
                            </div>
                          </div>
                        </div>
                        {isSelected ? <Check className="h-4 w-4 shrink-0 text-[#E50914]" /> : null}
                      </button>
                    );
                  })
                )}
              </div>
            </>
          )}
        </div>
      ) : null}
    </div>
  );
}
