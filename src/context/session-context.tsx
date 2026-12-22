'use client';

import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { SessionUser } from '@/types';

const SESSION_CACHE_KEY = 'furora_session_cache_v1';
const AUTH_SYNC_EVENT_KEY = 'furora_auth_event_v1';
const SESSION_CACHE_TTL_MS = 5 * 60 * 1000;
const FOCUS_REVALIDATE_COOLDOWN_MS = 4000;

export function broadcastAuthChange(user: { id?: string | null; role?: string | null } | null) {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(
      AUTH_SYNC_EVENT_KEY,
      JSON.stringify({
        ts: Date.now(),
        userId: user?.id || null,
        role: user?.role || null,
      })
    );
  } catch {
    // Ignore storage restriction errors
  }
}

function getRoleHomePath(role: string | null | undefined): string {
  if (role === 'ADMIN') return '/admin';
  if (role === 'VENDOR') return '/vendor';
  if (role === 'SALES') return '/sales';
  if (role === 'DELIVERY_AGENT') return '/agent';
  if (role === 'CUSTOMER') return '/customer/order';
  return '/login';
}

function isPathAllowedForRole(path: string, role: string | null | undefined): boolean {
  if (!role) return false;
  if (path.startsWith('/admin')) return role === 'ADMIN';
  if (path.startsWith('/vendor')) return role === 'VENDOR' || role === 'ADMIN';
  if (path.startsWith('/sales')) return role === 'SALES' || role === 'ADMIN';
  if (path.startsWith('/agent')) return role === 'DELIVERY_AGENT' || role === 'ADMIN';
  if (path.startsWith('/customer')) return role === 'CUSTOMER' || role === 'ADMIN';
  return true;
}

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
  const lastIdentityRef = useRef<{ id: string; role: string } | null>(null);
  const lastFetchAtRef = useRef<number>(0);
  const pathnameRef = useRef<string>(pathname);
  const redirectingRef = useRef(false);

  useEffect(() => {
    pathnameRef.current = pathname;
  }, [pathname]);

  const applyUser = useCallback((nextUser: SessionUser | null) => {
    const serialized = nextUser ? JSON.stringify(nextUser) : 'null';
    writeCachedSession(nextUser);
    if (serialized !== lastSerializedRef.current) {
      lastSerializedRef.current = serialized;
      setCurrentUser(nextUser);
    }

    const activePath = pathnameRef.current || '/';
    const prevIdentity = lastIdentityRef.current;
    const nextIdentity = nextUser ? { id: nextUser.id, role: nextUser.role } : null;
    lastIdentityRef.current = nextIdentity;

    // Cross-tab account switch or expiry guard on protected routes
    if (!isPublicPath(activePath) && !redirectingRef.current) {
      if (!nextIdentity) {
        redirectingRef.current = true;
        clearCachedSession();
        window.location.replace(`/login?redirect=${encodeURIComponent(activePath)}`);
        return;
      }
      if (!isPathAllowedForRole(activePath, nextIdentity.role)) {
        redirectingRef.current = true;
        window.location.replace(getRoleHomePath(nextIdentity.role));
        return;
      }
      if (prevIdentity && prevIdentity.id !== nextIdentity.id) {
        redirectingRef.current = true;
        window.location.replace(getRoleHomePath(nextIdentity.role));
      }
    }
  }, []);

  const fetchSession = useCallback(async () => {
    lastFetchAtRef.current = Date.now();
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
      lastIdentityRef.current = { id: cached.id, role: cached.role };
      setCurrentUser(cached);
      setLoading(false);
    }

    fetchSession();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Re-verify cookie session when returning to a tab or when another tab logs in/out
  useEffect(() => {
    const handleStorage = (e: StorageEvent) => {
      if (e.key === AUTH_SYNC_EVENT_KEY && !isPublicPath(pathnameRef.current)) {
        clearCachedSession();
        fetchSession();
      }
    };
    const handleFocusOrVisible = () => {
      if (document.visibilityState === 'hidden') return;
      if (isPublicPath(pathnameRef.current)) return;
      if (Date.now() - lastFetchAtRef.current < FOCUS_REVALIDATE_COOLDOWN_MS) return;
      fetchSession();
    };
    window.addEventListener('storage', handleStorage);
    window.addEventListener('focus', handleFocusOrVisible);
    document.addEventListener('visibilitychange', handleFocusOrVisible);
    return () => {
      window.removeEventListener('storage', handleStorage);
      window.removeEventListener('focus', handleFocusOrVisible);
      document.removeEventListener('visibilitychange', handleFocusOrVisible);
    };
  }, [fetchSession]);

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
    broadcastAuthChange(null);
    lastSerializedRef.current = 'null';
    lastIdentityRef.current = null;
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
