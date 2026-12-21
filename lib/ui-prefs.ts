'use client';

import { useCallback, useEffect, useState } from 'react';

/**
 * Interface preferences (panel widths, collapsed sections, open side panes),
 * kept apart from model data: changing one never rebuilds geometry or enters
 * the undo history.
 */
const KEY = 'p3d:ui';

function readAll(): Record<string, unknown> {
  try {
    const raw = typeof window !== 'undefined' ? localStorage.getItem(KEY) : null;
    const v = raw ? JSON.parse(raw) : {};
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  } catch {
    return {};
  }
}

export function readUiPref<T>(key: string, fallback: T): T {
  const v = readAll()[key];
  return v === undefined ? fallback : (v as T);
}

export function writeUiPref(key: string, value: unknown) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...readAll(), [key]: value }));
  } catch {
    /* storage unavailable: preferences are a convenience */
  }
}

/** A preference as React state; starts at the fallback and picks up the stored value after mount (no SSR mismatch). */
export function useUiPref<T>(key: string, fallback: T): [T, (v: T) => void] {
  const [value, setValue] = useState<T>(fallback);
  useEffect(() => setValue(readUiPref(key, fallback)), [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = useCallback(
    (v: T) => {
      setValue(v);
      writeUiPref(key, v);
    },
    [key],
  );
  return [value, set];
}

/** True while the media query matches (false during SSR and the first render). */
export function useMedia(query: string): boolean {
  const [match, setMatch] = useState(false);
  useEffect(() => {
    const m = window.matchMedia(query);
    const on = () => setMatch(m.matches);
    on();
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, [query]);
  return match;
}
