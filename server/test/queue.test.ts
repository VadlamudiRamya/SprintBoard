import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase } from '../src/db.ts';
import { handlers } from '../src/jobs/handlers.ts';
import { claimNext, enqueue, processNext, recoverStale, STALE_AFTER_MS, type Registry } from '../src/jobs/queue.ts';

const job = (db: ReturnType<typeof openDatabase>) => db.prepare('SELECT * FROM jobs').get() as any;
const later = (ms: number) => new Date(Date.now() + ms);

test('retries with backoff, rolls back partial writes, then succeeds', () => {
  const db = openDatabase(':memory:');
  db.exec('CREATE TABLE effects (n INTEGER)');
  let calls = 0;
  const registry: Registry = {
    flaky: { run(d) {
      d.prepare('INSERT INTO effects VALUES (1)').run();
      if (++calls < 3) throw new Error('boom');
    } },
  };
  enqueue(db, 'flaky', {});
  processNext(db, registry, later(0));
  assert.equal(job(db).status, 'pending');
  assert.equal(processNext(db, registry, later(0)), false, 'not due until the backoff passes');
  processNext(db, registry, later(60_000));
  processNext(db, registry, later(600_000));
  assert.equal(job(db).status, 'succeeded');
  assert.equal(job(db).attempts, 3);
  assert.deepEqual(db.prepare('SELECT COUNT(*) AS n FROM effects').get(), { n: 1 });
});

test('gives up after max attempts and runs the failure hook', () => {
  const db = openDatabase(':memory:');
  let gaveUp = '';
  const registry: Registry = {
    broken: { run() { throw new Error('nope'); }, onGiveUp: (_d, _p, e) => { gaveUp = e; } },
  };
  enqueue(db, 'broken', {}, { maxAttempts: 2 });
  processNext(db, registry, later(0));
  processNext(db, registry, later(600_000));
  assert.equal(job(db).status, 'failed');
  assert.equal(gaveUp, 'nope');
});

test('dedupe keys prevent duplicate jobs, and a claimed job is not claimed twice', () => {
  const db = openDatabase(':memory:');
  enqueue(db, 'x', {}, { dedupeKey: 'k' });
  enqueue(db, 'x', {}, { dedupeKey: 'k' });
  assert.deepEqual(db.prepare('SELECT COUNT(*) AS n FROM jobs').get(), { n: 1 });
  assert.ok(claimNext(db, later(0)));
  assert.equal(claimNext(db, later(0)), undefined);
});

test('recovers jobs abandoned by a crashed worker', () => {
  const db = openDatabase(':memory:');
  enqueue(db, 'x', {});
  claimNext(db, later(0));
  assert.equal(recoverStale(db, {}, later(1000)), 0);
  assert.equal(recoverStale(db, {}, later(STALE_AFTER_MS + 1000)), 1);
  assert.equal(job(db).status, 'pending');
});

test('reminder scan notifies once per task per day', () => {
  const db = openDatabase(':memory:');
  db.exec(`
    INSERT INTO users (id,name,email,password_hash) VALUES (1,'a','a@x.io','h');
    INSERT INTO projects (id,name) VALUES (1,'P');
    INSERT INTO user_stories (id,project_id,title,position) VALUES (1,1,'S',0);
    INSERT INTO tasks (story_id,title,assignee_id,due_date,position) VALUES
      (1,'late',1,'2026-01-01',0), (1,'soon',1,'2026-01-11',1), (1,'far',1,'2026-03-01',2);`);
  enqueue(db, 'reminders.scan', { today: '2026-01-10' });
  enqueue(db, 'reminders.scan', { today: '2026-01-10' });
  while (processNext(db, handlers, later(1000)));
  const messages = (db.prepare('SELECT message FROM notifications ORDER BY id').all() as any[]).map((r) => r.message);
  assert.equal(messages.length, 2);
  assert.match(messages[0], /late.*overdue/);
  assert.match(messages[1], /soon.*due tomorrow/);
});
