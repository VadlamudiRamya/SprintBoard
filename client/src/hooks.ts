import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api.ts';

export type LiveEvent =
  | { type: 'project.updated'; projectId: number; entity: string }
  | { type: 'notification.created'; userId: number; projectId: number }
  | { type: 'report.updated'; projectId: number; reportId: number };

const LIVE_EVENT_NAME = 'sprintboard:live';

/** Maintain one authenticated SSE stream per browser tab and broadcast events locally. */
export function useLiveConnection(enabled: boolean) {
  useEffect(() => {
    if (!enabled || typeof EventSource === 'undefined') return;
    const es = new EventSource('/api/events');
    const forward = (type: LiveEvent['type']) => (e: MessageEvent) => {
      try {
        const detail = JSON.parse(e.data) as LiveEvent;
        window.dispatchEvent(new CustomEvent(LIVE_EVENT_NAME, { detail: { ...detail, type } }));
      } catch {
        // ignore malformed ping/event payloads
      }
    };
    const onProject = forward('project.updated');
    const onNote = forward('notification.created');
    const onReport = forward('report.updated');
    es.addEventListener('project.updated', onProject);
    es.addEventListener('notification.created', onNote);
    es.addEventListener('report.updated', onReport);
    return () => {
      es.removeEventListener('project.updated', onProject);
      es.removeEventListener('notification.created', onNote);
      es.removeEventListener('report.updated', onReport);
      es.close();
    };
  }, [enabled]);
}

/** Subscribe to live SSE events matching a predicate. */
export function useLiveEvent(onEvent: (event: LiveEvent) => void) {
  const ref = useRef(onEvent);
  ref.current = onEvent;
  useEffect(() => {
    const handler = (e: Event) => ref.current((e as CustomEvent<LiveEvent>).detail);
    window.addEventListener(LIVE_EVENT_NAME, handler);
    return () => window.removeEventListener(LIVE_EVENT_NAME, handler);
  }, []);
}

/** Load a GET resource; `reload` refetches. Visibility-aware optional polling. */
export function useResource<T>(path: string, pollMs?: number) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState('');
  const latest = useRef(0);
  const reload = useCallback(async () => {
    const seq = ++latest.current;
    try {
      const next = await api<T>('GET', path);
      if (seq === latest.current) { setData(next); setError(''); }
    } catch (e) {
      if (seq === latest.current) setError((e as Error).message);
    }
  }, [path]);
  useEffect(() => {
    setData(undefined);
    void reload();
    if (!pollMs) return;
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') void reload();
    }, pollMs);
    const onVisible = () => {
      if (document.visibilityState === 'visible') void reload();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [reload, pollMs]);
  return { data, setData, error, reload };
}

/** Run a mutation, surface its error, and refresh afterwards (also after a 409). */
export function useAction(after?: () => unknown) {
  const [error, setError] = useState('');
  const run = useCallback(async (fn: () => Promise<unknown>) => {
    setError('');
    try {
      await fn();
      await after?.();
      return true;
    } catch (e) {
      setError((e as Error).message);
      await after?.();
      return false;
    }
  }, [after]);
  return { run, error, clearError: () => setError('') };
}

export type ThemeMode = 'system' | 'light' | 'dark';
const THEME_KEY = 'sprintboard.theme';

export function applyTheme(mode: ThemeMode) {
  const root = document.documentElement;
  if (mode === 'system') root.removeAttribute('data-theme');
  else root.setAttribute('data-theme', mode);
}

export function getSavedTheme(): ThemeMode {
  try {
    const v = localStorage.getItem(THEME_KEY);
    if (v === 'light' || v === 'dark' || v === 'system') return v;
  } catch { /* ignore storage errors */ }
  return 'system';
}

export function useTheme() {
  const [theme, setTheme] = useState<ThemeMode>(getSavedTheme);
  useEffect(() => {
    applyTheme(theme);
    try { localStorage.setItem(THEME_KEY, theme); } catch { /* ignore */ }
  }, [theme]);
  const cycleTheme = useCallback(() => {
    setTheme((t) => (t === 'system' ? 'light' : t === 'light' ? 'dark' : 'system'));
  }, []);
  return { theme, cycleTheme };
}

export function useDebouncedValue<T>(value: T, delayMs = 200): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);
  return debounced;
}
