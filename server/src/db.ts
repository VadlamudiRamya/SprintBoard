import Database, { type Statement } from 'better-sqlite3';
import { readFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';

export type DB = Database.Database;

export type LiveEvent =
  | { type: 'project.updated'; projectId: number; entity: string }
  | { type: 'notification.created'; userId: number; projectId: number }
  | { type: 'report.updated'; projectId: number; reportId: number };

const stmtCache = new WeakMap<DB, Map<string, Statement>>();
const listeners = new WeakMap<DB, Set<(event: LiveEvent) => void>>();

/** Return a cached prepared statement for this database instance. */
export function stmt<T extends unknown[] | Record<string, unknown> = unknown[], R = unknown>(
  db: DB,
  sql: string,
): Statement<T, R> {
  let cache = stmtCache.get(db);
  if (!cache) {
    cache = new Map();
    stmtCache.set(db, cache);
  }
  let prepared = cache.get(sql);
  if (!prepared) {
    prepared = db.prepare(sql);
    cache.set(sql, prepared);
  }
  return prepared as Statement<T, R>;
}

/** Publish a live domain event to in-process SSE subscribers for this database. */
export function publishEvent(db: DB, event: LiveEvent) {
  const set = listeners.get(db);
  if (!set || set.size === 0) return;
  for (const fn of set) {
    try {
      fn(event);
    } catch {
      // Never let a disconnected subscriber break a request or worker transaction.
    }
  }
}

/** Subscribe to live domain events for this database; returns an unsubscribe callback. */
export function subscribeEvents(db: DB, fn: (event: LiveEvent) => void) {
  let set = listeners.get(db);
  if (!set) {
    set = new Set();
    listeners.set(db, set);
  }
  set.add(fn);
  return () => {
    set.delete(fn);
  };
}

export function openDatabase(file: string): DB {
  if (file !== ':memory:') mkdirSync(path.dirname(file), { recursive: true });
  const db = new Database(file);
  db.pragma('journal_mode = WAL');
  db.pragma('synchronous = NORMAL');
  db.pragma('temp_store = MEMORY');
  db.pragma('cache_size = -16000');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');
  db.exec(readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'));
  return db;
}

export const nowIso = () => new Date().toISOString();
