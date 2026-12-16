/**
 * A small durable job queue stored in SQLite.
 *
 * Guarantees:
 *  - Enqueueing happens inside the caller's transaction (transactional outbox), so a
 *    change and its follow-up job are committed together or not at all.
 *  - A handler's database writes and the "succeeded" mark share one transaction, so
 *    database side effects apply exactly once. Handlers must stay synchronous.
 *  - Failures are retried with exponential backoff, then parked as "failed".
 *  - Jobs left "running" by a crashed worker are recovered after a timeout.
 */
import { nowIso, stmt, type DB } from '../db.ts';

export interface Job {
  id: number; type: string; payload: string;
  status: 'pending' | 'running' | 'succeeded' | 'failed';
  attempts: number; max_attempts: number; run_at: string; last_error: string | null;
}
export type Handler = (db: DB, payload: any) => void;
export interface HandlerDef {
  run: Handler;
  /** Called once when all attempts are used up. */
  onGiveUp?: (db: DB, payload: any, error: string) => void;
}
export type Registry = Record<string, HandlerDef>;

export const STALE_AFTER_MS = 5 * 60_000;

export function enqueue(
  db: DB, type: string, payload: unknown,
  opts: { dedupeKey?: string; runAt?: Date; maxAttempts?: number } = {},
) {
  stmt(db,
    `INSERT INTO jobs (type, payload, run_at, max_attempts, dedupe_key, created_at)
     VALUES (?,?,?,?,?,?) ON CONFLICT(dedupe_key) DO NOTHING`,
  ).run(type, JSON.stringify(payload), (opts.runAt ?? new Date()).toISOString(),
    opts.maxAttempts ?? 5, opts.dedupeKey ?? null, nowIso());
}

/** 2s, 4s, 8s ... capped at 5 minutes, with up to 20% jitter. */
export function backoffMs(attempt: number, random = Math.random) {
  const base = Math.min(1000 * 2 ** attempt, 300_000);
  return Math.round(base * (1 + random() * 0.2));
}

/** Atomically claim the oldest due job. Safe with several worker processes. */
export function claimNext(db: DB, now = new Date()): Job | undefined {
  return stmt(db,
    `UPDATE jobs SET status='running', attempts=attempts+1, locked_at=@now
     WHERE id = (SELECT id FROM jobs WHERE status='pending' AND run_at <= @now ORDER BY run_at, id LIMIT 1)
     RETURNING *`,
  ).get({ now: now.toISOString() }) as Job | undefined;
}

function fail(db: DB, job: Job, registry: Registry, error: string, now: Date) {
  db.transaction(() => {
    if (job.attempts >= job.max_attempts) {
      stmt(db, "UPDATE jobs SET status='failed', last_error=?, locked_at=NULL, finished_at=? WHERE id=?")
        .run(error, now.toISOString(), job.id);
      registry[job.type]?.onGiveUp?.(db, JSON.parse(job.payload), error);
    } else {
      const next = new Date(now.getTime() + backoffMs(job.attempts));
      stmt(db, "UPDATE jobs SET status='pending', last_error=?, locked_at=NULL, run_at=? WHERE id=?")
        .run(error, next.toISOString(), job.id);
    }
  }).immediate();
}

export function recoverStale(db: DB, registry: Registry, now = new Date()) {
  const cutoff = new Date(now.getTime() - STALE_AFTER_MS).toISOString();
  const stale = stmt(db, "SELECT * FROM jobs WHERE status='running' AND locked_at < ?").all(cutoff) as Job[];
  for (const job of stale) fail(db, job, registry, 'Worker stopped while running the job', now);
  return stale.length;
}

/** Process one due job. Returns false when there is nothing to do. */
export function processNext(db: DB, registry: Registry, now = new Date()): boolean {
  const job = claimNext(db, now);
  if (!job) return false;
  try {
    const handler = registry[job.type];
    if (!handler) throw new Error(`No handler for job type "${job.type}"`);
    db.transaction(() => {
      handler.run(db, JSON.parse(job.payload));
      stmt(db, "UPDATE jobs SET status='succeeded', locked_at=NULL, last_error=NULL, finished_at=? WHERE id=?")
        .run(now.toISOString(), job.id);
    }).immediate();
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`[jobs] ${job.type} #${job.id} attempt ${job.attempts} failed: ${message}`);
    fail(db, job, registry, message, now);
  }
  return true;
}
