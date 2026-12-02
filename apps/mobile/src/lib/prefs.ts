import { storage } from './storage';
import { useEffect, useState } from 'react';

/** A small preference remembered on the phone (a view mode…), with a default until it's read. */
export function usePref<T extends string>(key: string, fallback: T): [T, (value: T) => void] {
  const [value, setValue] = useState<T>(fallback);
  useEffect(() => {
    storage.get(`pref.${key}`).then((v) => v && setValue(v as T));
  }, [key]);
  const set = (v: T) => {
    setValue(v);
    storage.set(`pref.${key}`, v);
  };
  return [value, set];
}
