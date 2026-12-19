import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, getToken, setToken, setUnauthorizedHandler } from './api';
import { clearPhotoCache } from './photos';
import { clearApiCaches } from './api';
import type { User } from './types';

const USER_KEY = 'garagedo.user';

interface AuthCtx {
  user: User | null;
  signedIn: boolean;
  signIn: (token: string, user: User) => void;
  signOut: () => void;
  setUser: (u: User) => void;
}

const Ctx = createContext<AuthCtx | null>(null);

function readCachedUser(): User | null {
  try {
    const s = localStorage.getItem(USER_KEY);
    return s ? (JSON.parse(s) as User) : null;
  } catch {
    return null;
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [signedIn, setSignedIn] = useState<boolean>(() => !!getToken());
  const [user, setUserState] = useState<User | null>(() => (getToken() ? readCachedUser() : null));

  const setUser = useCallback((u: User) => {
    setUserState(u);
    localStorage.setItem(USER_KEY, JSON.stringify(u));
  }, []);

  const signOut = useCallback(() => {
    setToken(null);
    localStorage.removeItem(USER_KEY);
    localStorage.removeItem('garagedo.bike');
    clearPhotoCache();
    clearApiCaches();
    setUserState(null);
    setSignedIn(false);
  }, []);

  const signIn = useCallback(
    (token: string, u: User) => {
      setToken(token);
      setUser(u);
      setSignedIn(true);
    },
    [setUser],
  );

  useEffect(() => {
    setUnauthorizedHandler(() => signOut());
    return () => setUnauthorizedHandler(null);
  }, [signOut]);

  // Refresh the profile once per session.
  useEffect(() => {
    if (!signedIn) return;
    api.me().then(setUser).catch(() => undefined);
  }, [signedIn, setUser]);

  const value = useMemo(() => ({ user, signedIn, signIn, signOut, setUser }), [user, signedIn, signIn, signOut, setUser]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const c = useContext(Ctx);
  if (!c) throw new Error('useAuth outside AuthProvider');
  return c;
}
