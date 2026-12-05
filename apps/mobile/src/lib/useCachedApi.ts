import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { errorText, useApp } from './app';
import { dataCache } from './cache';

/** Shows the last cached body immediately, then silently revalidates it on every focus. */
export function useCachedApi<T>(path: string | null) {
  const { api, t } = useApp();
  const [result, setResult] = useState(() => ({
    path,
    data: path ? dataCache.peek<T>(path) : null,
    error: '',
  }));
  const latest = useRef(0);

  const reload = useCallback(async () => {
    const request = ++latest.current;
    if (!path) return;
    const cached = dataCache.peek<T>(path);
    setResult({ path, data: cached, error: '' });
    try {
      const fresh = await api<T>(path);
      if (request === latest.current) setResult({ path, data: fresh, error: '' });
    } catch (e) {
      // Cached data remains visible offline; only a cache miss is a blocking error.
      if (request === latest.current && cached === null) setResult({ path, data: null, error: errorText(e, t) });
    }
  }, [api, path, t]);

  useFocusEffect(useCallback(() => {
    void reload();
    return () => { latest.current += 1; };
  }, [reload]));

  return {
    data: result.path === path ? result.data : path ? dataCache.peek<T>(path) : null,
    error: result.path === path ? result.error : '',
    reload,
  };
}
