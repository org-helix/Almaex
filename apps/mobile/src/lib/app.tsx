/**
 * App state shared by every screen: the server, the signed-in user, language and theme,
 * and `api()` to call the server. Stored in the system keychain (expo-secure-store).
 */
import type { Health, User } from '@helix-study/shared';
import * as SecureStore from 'expo-secure-store';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { dictionaries, systemLang, type Lang } from './i18n';
import { dark, light, type Palette } from './theme';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE';

/** Calls a server. A network failure is an ApiError with status 0. */
export async function request<T>(server: string, path: string, method: Method = 'GET', body?: unknown, token?: string | null): Promise<T> {
  let res: Response;
  try {
    res = await fetch(server + path, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'unreachable');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, (data as { error?: string }).error ?? `HTTP ${res.status}`);
  return data as T;
}

/** `mon-serveur.vercel.app/` → `https://mon-serveur.vercel.app`. */
export function normalizeServer(input: string): string {
  const s = input.trim().replace(/\/+$/, '');
  return /^https?:\/\//i.test(s) ? s : `https://${s}`;
}

export async function checkServer(server: string): Promise<Health> {
  const health = await request<Health>(server, '/api/health');
  if (health.app !== 'helix-study') throw new ApiError(-1, 'notHelix');
  return health;
}

type Status = 'loading' | 'signedOut' | 'offline' | 'ready';

interface App {
  status: Status;
  server: string | null;
  user: User | null;
  lang: Lang;
  t: (typeof dictionaries)[Lang];
  colors: Palette;
  api: <T = unknown>(path: string, method?: Method, body?: unknown) => Promise<T>;
  signIn: (server: string, token: string, user: User) => Promise<void>;
  signOut: () => Promise<void>;
  setUser: (user: User) => void;
  setLang: (lang: Lang) => void;
  setDark: (dark: boolean) => void;
  reload: () => void;
}

const Context = createContext<App | null>(null);

export function useApp(): App {
  const app = useContext(Context);
  if (!app) throw new Error('useApp outside AppProvider');
  return app;
}

const store = {
  get: (key: string) => SecureStore.getItemAsync(key).catch(() => null),
  set: (key: string, value: string | null) =>
    (value === null ? SecureStore.deleteItemAsync(key) : SecureStore.setItemAsync(key, value)).catch(() => {}),
};

export function AppProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>('loading');
  const [server, setServer] = useState<string | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [lang, setLangState] = useState<Lang>(systemLang());
  const [isDark, setDarkState] = useState(true);
  const [attempt, setAttempt] = useState(0);

  // Start: read what was saved, then fetch the user (online-only for now).
  useEffect(() => {
    (async () => {
      const [s, tk, l, th] = await Promise.all(['server', 'token', 'lang', 'theme'].map(store.get));
      if (l === 'fr' || l === 'en') setLangState(l);
      if (th) setDarkState(th !== 'light');
      setServer(s);
      setToken(tk);
      if (!s || !tk) return setStatus('signedOut');
      try {
        setUser(await request<User>(s, '/api/me', 'GET', undefined, tk));
        setStatus('ready');
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) {
          await store.set('token', null);
          setToken(null);
          setStatus('signedOut');
        } else setStatus('offline');
      }
    })();
  }, [attempt]);

  const signOutLocal = useCallback(async () => {
    await store.set('token', null);
    setToken(null);
    setUser(null);
    setStatus('signedOut');
  }, []);

  const value = useMemo<App>(
    () => ({
      status,
      server,
      user,
      lang,
      t: dictionaries[lang],
      colors: isDark ? dark : light,
      api: async (path, method, body) => {
        try {
          return await request(server!, path, method, body, token);
        } catch (e) {
          if (e instanceof ApiError && e.status === 401) await signOutLocal();
          throw e;
        }
      },
      signIn: async (s, tk, u) => {
        await Promise.all([store.set('server', s), store.set('token', tk)]);
        setServer(s);
        setToken(tk);
        setUser(u);
        setStatus('ready');
      },
      signOut: async () => {
        if (server && token) await request(server, '/api/auth/logout', 'POST', {}, token).catch(() => {});
        await signOutLocal();
      },
      setUser,
      setLang: (l) => {
        setLangState(l);
        store.set('lang', l);
      },
      setDark: (d) => {
        setDarkState(d);
        store.set('theme', d ? 'dark' : 'light');
      },
      reload: () => {
        setStatus('loading');
        setAttempt((n) => n + 1);
      },
    }),
    [status, server, token, user, lang, isDark, signOutLocal],
  );

  return <Context.Provider value={value}>{children}</Context.Provider>;
}

/** The message to show for an error from `request`. */
export function errorText(e: unknown, t: App['t']): string {
  if (e instanceof ApiError && e.status === 0) return t.unreachable;
  if (e instanceof ApiError && e.status === -1) return t.notHelix;
  if (e instanceof ApiError && e.status === 401) return t.wrongLogin;
  if (e instanceof ApiError && e.status === 409) return t.alreadySetUp;
  if (e instanceof ApiError && e.status === 429) return t.tooMany;
  return e instanceof Error ? e.message : String(e);
}
