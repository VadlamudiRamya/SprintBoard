import type { DB } from '../db.ts';
import { handlers, scheduleReminderScan } from './handlers.ts';
import { processNext, recoverStale } from './queue.ts';

export function startWorker(db: DB, pollMs: number) {
  let stopped = false;
  let timer: NodeJS.Timeout;
  const tick = () => {
    if (stopped) return;
    let busy = false;
    try {
      recoverStale(db, handlers);
      scheduleReminderScan(db); // hourly; notifications are still at most one per task per day
      busy = processNext(db, handlers);
    } catch (err) {
      console.error('[worker] tick failed', err);
    }
    timer = setTimeout(tick, busy ? 0 : pollMs);
  };
  tick();
  return () => { stopped = true; clearTimeout(timer); };
}
