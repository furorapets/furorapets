'use client';

import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { SessionUser } from '@/types';

const SESSION_CACHE_KEY = 'furora_session_cache_v1';
const SESSION_CACHE_TTL_MS = 5 * 60 * 1000;

export function clearCachedSession() {
  if (typeof window === 'undefined') return;
  try {
    sessionStorage.removeItem(SESSION_CACHE_KEY);
  } catch {
    // Ignore storage restriction errors
  }
}

function readCachedSession(): SessionUser | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = sessionStorage.getItem(SESSION_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed?.user || !parsed?.ts) return null;
    if (Date.now() - Number(parsed.ts) > SESSION_CACHE_TTL_MS) {
      sessionStorage.removeItem(SESSION_CACHE_KEY);
      return null;
    }
    return parsed.user as SessionUser;
  } catch {
    return null;
  }
}

function writeCachedSession(user: SessionUser | null) {
  if (typeof window === 'undefined') return;
  try {
    if (!user) {
      sessionStorage.removeItem(SESSION_CACHE_KEY);
    } else {
      sessionStorage.setItem(SESSION_CACHE_KEY, JSON.stringify({ user, ts: Date.now() }));
    }
  } catch {
    // Ignore storage restriction errors
  }
}

const PUBLIC_PATHS = ['/login', '/partner/onboard', '/track', '/records/', '/pets/', '/certificate/'];

function isPublicPath(path: string): boolean {
  return PUBLIC_PATHS.some((p) => path.startsWith(p));
}

interface SessionContextType {
  currentUser: SessionUser | null;
  loading: boolean;
  refreshSession: () => Promise<void>;
  logout: () => Promise<void>;
}

const SessionContext = createContext<SessionContextType>({
  currentUser: null,
  loading: true,
  refreshSession: async () => {},
  logout: async () => {},
});

export function SessionProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [currentUser, setCurrentUser] = useState<SessionUser | null>(null);
  const [loading, setLoading] = useState(true);
  const hasFetchedOnceRef = useRef(false);
  const lastSerializedRef = useRef<string>('null');

  const applyUser = useCallback((nextUser: SessionUser | null) => {
    const serialized = nextUser ? JSON.stringify(nextUser) : 'null';
    writeCachedSession(nextUser);
    if (serialized !== lastSerializedRef.current) {
      lastSerializedRef.current = serialized;
      setCurrentUser(nextUser);
    }
  }, []);

  const fetchSession = useCallback(async () => {
    try {
      const res = await fetch('/api/auth/me', { cache: 'no-store' });
      const data = await res.json();
      if (data.success && data.user) {
        applyUser(data.user);
      } else {
        applyUser(null);
      }
    } catch (e) {
      console.error('Session fetch error:', e);
      applyUser(null);
    } finally {
      hasFetchedOnceRef.current = true;
      setLoading(false);
    }
  }, [applyUser]);

  // Initial mount: hydrate optimistically from sessionStorage, then confirm once against /api/auth/me
  useEffect(() => {
    if (isPublicPath(pathname)) {
      hasFetchedOnceRef.current = true;
      setLoading(false);
      return;
    }

    const cached = readCachedSession();
    if (cached) {
      lastSerializedRef.current = JSON.stringify(cached);
      setCurrentUser(cached);
      setLoading(false);
    }

    fetchSession();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Only re-validate session on navigation if user transitioned into a protected route without an active session
  useEffect(() => {
    if (isPublicPath(pathname)) {
      if (pathname.startsWith('/login')) {
        clearCachedSession();
      }
      return;
    }
    if (!hasFetchedOnceRef.current || !currentUser) {
      fetchSession();
    }
  }, [pathname, currentUser, fetchSession]);

  const logout = useCallback(async () => {
    clearCachedSession();
    lastSerializedRef.current = 'null';
    setCurrentUser(null);
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
    } catch (e) {
      console.error('Logout error:', e);
    }
    window.location.href = '/login';
  }, []);

  return (
    <SessionContext.Provider
      value={{
        currentUser,
        loading,
        refreshSession: fetchSession,
        logout,
      }}
    >
      {children}
    </SessionContext.Provider>
  );
}

export function useSession() {
  return useContext(SessionContext);
}
