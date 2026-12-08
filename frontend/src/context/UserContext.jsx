import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useQuery } from '@apollo/client';
import { GET_USERS } from '../graphql/queries.js';

const ACTIVE_USER_KEY = 'dcic_flix_active_user';
const WATCHLIST_KEY_PREFIX = 'dcic_flix_watchlist_';

const UserContext = createContext(null);

function readStoredUser() {
  try {
    const raw = window.localStorage.getItem(ACTIVE_USER_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (
      parsed &&
      typeof parsed.userId === 'string' &&
      parsed.userId.trim() &&
      parsed.userId !== 'usr_0000' &&
      typeof parsed.userName === 'string'
    ) {
      return parsed;
    }
  } catch {
    return null;
  }
  return null;
}

function readWatchlist(userId) {
  if (!userId) return [];
  try {
    const raw = window.localStorage.getItem(`${WATCHLIST_KEY_PREFIX}${userId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function persistJson(key, value) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // localStorage puede fallar en modo privado o por cuota excedida.
  }
}

export function getUserInitials(userName, userId) {
  const source = (userName || userId || 'U').trim();
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

export function UserProvider({ children }) {
  const [activeUser, setActiveUserState] = useState(() => readStoredUser());
  const [watchlist, setWatchlist] = useState(() => readWatchlist(readStoredUser()?.userId));

  const { data } = useQuery(GET_USERS, {
    variables: { limit: 50 },
    fetchPolicy: 'cache-first',
  });

  const initialUsers = data?.users ?? [];

  useEffect(() => {
    if (!activeUser && initialUsers.length > 0) {
      const preferred =
        initialUsers.find((u) => u.userId === 'usr_0937') || initialUsers[0];
      setActiveUserState(preferred);
      persistJson(ACTIVE_USER_KEY, preferred);
    }
  }, [activeUser, initialUsers]);

  useEffect(() => {
    setWatchlist(readWatchlist(activeUser?.userId));
  }, [activeUser?.userId]);

  const setActiveUser = useCallback((user) => {
    if (!user?.userId || user.userId === 'usr_0000') return;
    const normalized = {
      userId: user.userId,
      userName: user.userName || user.userId,
    };
    setActiveUserState(normalized);
    persistJson(ACTIVE_USER_KEY, normalized);
  }, []);

  const isInWatchlist = useCallback(
    (movieId) => watchlist.some((item) => item.id === movieId),
    [watchlist]
  );

  const toggleWatchlist = useCallback(
    (movie) => {
      if (!activeUser?.userId || !movie?.id) return;
      setWatchlist((prev) => {
        const exists = prev.some((item) => item.id === movie.id);
        const next = exists
          ? prev.filter((item) => item.id !== movie.id)
          : [
              {
                id: movie.id,
                title: movie.title,
                year: movie.year ?? null,
                genres: Array.isArray(movie.genres) ? movie.genres : [],
                poster: movie.poster ?? null,
                rated: movie.rated ?? null,
                imdb: movie.imdb
                  ? {
                      id: movie.imdb.id ?? null,
                      rating: movie.imdb.rating ?? null,
                      votes: movie.imdb.votes ?? null,
                    }
                  : null,
                communityRating: movie.communityRating ?? null,
                reviewCount: movie.reviewCount ?? 0,
              },
              ...prev,
            ];
        persistJson(`${WATCHLIST_KEY_PREFIX}${activeUser.userId}`, next);
        return next;
      });
    },
    [activeUser?.userId]
  );

  const value = useMemo(
    () => ({
      activeUser,
      setActiveUser,
      initialUsers,
      watchlist,
      isInWatchlist,
      toggleWatchlist,
    }),
    [activeUser, setActiveUser, initialUsers, watchlist, isInWatchlist, toggleWatchlist]
  );

  return <UserContext.Provider value={value}>{children}</UserContext.Provider>;
}

export function useUser() {
  const ctx = useContext(UserContext);
  if (!ctx) {
    throw new Error('useUser debe utilizarse dentro de UserProvider');
  }
  return ctx;
}
