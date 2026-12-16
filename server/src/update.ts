import { nowIso, type DB } from './db.ts';
import { conflict } from './errors.ts';

/**
 * Optimistic-concurrency update. `columns` maps API field names to column names and is the
 * allow-list of what may be written; values are always bound parameters.
 */
export function updateVersioned(
  db: DB, table: 'projects' | 'user_stories' | 'tasks', id: number,
  columns: Record<string, string>, body: { version: number } & Record<string, unknown>,
) {
  const sets = ['version = version + 1', 'updated_at = ?'];
  const values: unknown[] = [nowIso()];
  for (const [field, column] of Object.entries(columns)) {
    if (body[field] !== undefined) {
      sets.push(`${column} = ?`);
      values.push(body[field]);
    }
  }
  const { changes } = db.prepare(`UPDATE ${table} SET ${sets.join(', ')} WHERE id = ? AND version = ?`)
    .run(...values, id, body.version);
  if (changes === 0) throw conflict('This item was changed by someone else. Close it, then open it again to get the latest version.');
}
