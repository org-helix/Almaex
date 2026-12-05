/**
 * App state shared by every screen: the server, the signed-in user, language and theme,
 * and `api()` to call the server. Stored in the system keychain (expo-secure-store).
 */
import { GLOBAL_SERVER, type Health, type User } from '@helix-study/shared';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react';
import { dataCache } from './cache';
import { dictionaries, systemLang, type Lang } from './i18n';
import { storage as store } from './storage';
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

/** The shared almaex server; EXPO_PUBLIC_GLOBAL_SERVER points a development build elsewhere. */
export const globalServer: string = process.env.EXPO_PUBLIC_GLOBAL_SERVER || GLOBAL_SERVER;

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
  /** A call whose body or answer isn't JSON (images): the response as it comes. */
  fetchRaw: (path: string, init?: { method?: Method; body?: Blob; contentType?: string }) => Promise<Response>;
  /** Moving decorations (the menu's water, the timer's ripples); off saves battery. */
  motion: boolean;
  setMotion: (on: boolean) => void;
  /** The tablet menu on the right of the screen instead of the left. */
  menuRight: boolean;
  setMenuRight: (right: boolean) => void;
  signIn: (server: string, token: string, user: User) => Promise<void>;
  signOut: () => Promise<void>;
  setUser: (user: User) => void;
  setLang: (lang: Lang) => void;
  setDark: (dark: boolean) => void;
  reload: () => void;
}

const FolderContext = createContext<{
  expanded: ReadonlySet<string>;
  setExpanded: Dispatch<SetStateAction<ReadonlySet<string>>>;
} | null>(null);

export function useExpandedFolders() {
  const folders = useContext(FolderContext);
  if (!folders) throw new Error('useExpandedFolders outside AppProvider');
  return folders;
}

const Context = createContext<App | null>(null);

export function useApp(): App {
  const app = useContext(Context);
  if (!app) throw new Error('useApp outside AppProvider');
  return app;
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>('loading');
  const [server, setServer] = useState<string | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [lang, setLangState] = useState<Lang>(systemLang());
  const [isDark, setDarkState] = useState(true);
  const [motion, setMotionState] = useState(true);
  const [menuRight, setMenuRightState] = useState(false);
  const [expandedFolders, setExpandedFolders] = useState<ReadonlySet<string>>(() => new Set());
  const [attempt, setAttempt] = useState(0);

  // Start with the last account and cache: reading still works offline, /api/me revalidates.
  useEffect(() => {
    (async () => {
      const [s, tk, l, th, mo, menu] = await Promise.all(['server', 'token', 'lang', 'theme', 'motion', 'menu'].map(store.get));
      if (l === 'fr' || l === 'en') setLangState(l);
      if (th) setDarkState(th !== 'light');
      setMotionState(mo !== 'off');
      setMenuRightState(menu === 'right');
      setServer(s);
      setToken(tk);
      if (!s || !tk) return setStatus('signedOut');
      const cached = await dataCache.restoreUser(s);
      if (cached) {
        await dataCache.configure(s, cached);
        setUser(cached);
        setStatus('ready');
      }
      try {
        const fresh = await request<User>(s, '/api/me', 'GET', undefined, tk);
        if (cached) await dataCache.rememberUser(fresh);
        else await dataCache.configure(s, fresh);
        setUser(fresh);
        setStatus('ready');
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) {
          await dataCache.clear();
          await store.set('token', null);
          setToken(null);
          setUser(null);
          setExpandedFolders(new Set());
          setStatus('signedOut');
        } else if (!cached) setStatus('offline');
      }
    })();
  }, [attempt]);

  const signOutLocal = useCallback(async () => {
    await dataCache.clear();
    await store.set('token', null);
    setToken(null);
    setUser(null);
    setExpandedFolders(new Set());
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
      api: async <T,>(path: string, method: Method = 'GET', body?: unknown) => {
        if (!server) throw new ApiError(0, 'unreachable');
        const session = dataCache.sessionId;
        const ticket = method === 'GET' && path !== '/api/calendars/feed' ? dataCache.ticket(path) : null;
        try {
          const result = await request<T>(server, path, method, body, token);
          if (session === dataCache.sessionId) {
            if (ticket) dataCache.commit(ticket, path, result);
            else dataCache.mutated(method, path, result);
          }
          return result;
        } catch (e) {
          if (e instanceof ApiError && e.status === 401 && session === dataCache.sessionId) await signOutLocal();
          throw e;
        }
      },
      fetchRaw: async (path, init = {}) => {
        if (!server) throw new ApiError(0, 'unreachable');
        const session = dataCache.sessionId;
        let res: Response;
        try {
          res = await fetch(server + path, {
            method: init.method ?? 'GET',
            headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(init.contentType ? { 'content-type': init.contentType } : {}) },
            body: init.body,
          });
        } catch {
          throw new ApiError(0, 'unreachable');
        }
        if (res.status === 401 && session === dataCache.sessionId) await signOutLocal();
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          throw new ApiError(res.status, (data as { error?: string }).error ?? `HTTP ${res.status}`);
        }
        return res;
      },
      motion,
      setMotion: (on) => {
        setMotionState(on);
        store.set('motion', on ? 'on' : 'off');
      },
      menuRight,
      setMenuRight: (right) => {
        setMenuRightState(right);
        store.set('menu', right ? 'right' : 'left');
      },
      signIn: async (s, tk, u) => {
        await Promise.all([store.set('server', s), store.set('token', tk)]);
        await dataCache.configure(s, u);
        setServer(s);
        setToken(tk);
        setUser(u);
        setExpandedFolders(new Set());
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
    [status, server, token, user, lang, isDark, motion, menuRight, signOutLocal],
  );

  return (
    <Context.Provider value={value}>
      <FolderContext.Provider value={{ expanded: expandedFolders, setExpanded: setExpandedFolders }}>
        {children}
      </FolderContext.Provider>
    </Context.Provider>
  );
}

/** The message to show for an error from `request`. */
export function errorText(e: unknown, t: App['t']): string {
  if (e instanceof ApiError && e.status === 0) return t.unreachable;
  if (e instanceof ApiError && e.status === -1) return t.notHelix;
  if (e instanceof ApiError && e.status === 401) return t.wrongLogin;
  if (e instanceof ApiError && e.status === 409) return t.alreadySetUp;
  if (e instanceof ApiError && e.status === 429) return t.tooMany;
  if (e instanceof ApiError && e.status === 410) return t.invalidInvite;
  if (e instanceof ApiError && e.status === 422) return t.emailTaken;
  if (e instanceof ApiError && e.status === 503) return t.serverFull;
  if (e instanceof ApiError && e.status === 507) return t.imageSpaceFull;
  return e instanceof Error ? e.message : String(e);
}
