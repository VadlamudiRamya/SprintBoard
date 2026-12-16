/** Row mapping and the access checks every route goes through. */
import { stmt, type DB } from './db.ts';
import { notFound } from './errors.ts';

const camelKeyCache = new Map<string, string>();
function toCamelKey(key: string): string {
  let mapped = camelKeyCache.get(key);
  if (mapped === undefined) {
    mapped = key.replace(/_(\w)/g, (_, c) => c.toUpperCase());
    camelKeyCache.set(key, mapped);
  }
  return mapped;
}

export const camel = <T = any>(row: any): T => {
  if (!row || typeof row !== 'object') return row;
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(row)) out[toCamelKey(key)] = row[key];
  return out as T;
};

export function isProjectMember(db: DB, projectId: number, userId: number): boolean {
  return !!stmt(db, 'SELECT 1 FROM project_members WHERE project_id=? AND user_id=?').get(projectId, userId);
}

/**
 * Each lookup joins to project_members, so "does not exist" and "not yours" are
 * indistinguishable (404). This prevents probing for other teams' ids.
 */
export function getProject(db: DB, projectId: number, userId: number) {
  const row = stmt(db,
    `SELECT p.*, m.role FROM projects p JOIN project_members m ON m.project_id=p.id AND m.user_id=?
     WHERE p.id=?`,
  ).get(userId, projectId);
  if (!row) throw notFound('Project');
  return camel(row);
}

export function getStory(db: DB, storyId: number, userId: number) {
  const row = stmt(db,
    `SELECT s.* FROM user_stories s JOIN project_members m ON m.project_id=s.project_id AND m.user_id=?
     WHERE s.id=?`,
  ).get(userId, storyId);
  if (!row) throw notFound('User story');
  return camel(row);
}

export function getTask(db: DB, taskId: number, userId: number) {
  const row = stmt(db,
    `SELECT t.*, s.project_id FROM tasks t JOIN user_stories s ON s.id=t.story_id
     JOIN project_members m ON m.project_id=s.project_id AND m.user_id=? WHERE t.id=?`,
  ).get(userId, taskId);
  if (!row) throw notFound('Task');
  return camel(row);
}

export function getComment(db: DB, commentId: number, userId: number) {
  const row = stmt(db,
    `SELECT c.id, c.task_id, c.user_id, u.name AS author, c.body, c.created_at, s.project_id, m.role AS project_role
     FROM comments c
     JOIN users u ON u.id = c.user_id
     JOIN tasks t ON t.id = c.task_id
     JOIN user_stories s ON s.id = t.story_id
     JOIN project_members m ON m.project_id = s.project_id AND m.user_id = ?
     WHERE c.id = ?`,
  ).get(userId, commentId);
  if (!row) throw notFound('Comment');
  return camel(row);
}

export const listMembers = (db: DB, projectId: number) =>
  stmt(db,
    `SELECT u.id, u.name, u.email, m.role FROM project_members m JOIN users u ON u.id=m.user_id
     WHERE m.project_id=? ORDER BY u.name`,
  ).all(projectId) as { id: number; name: string; email: string; role: 'owner' | 'member' }[];

type Ordered = { table: 'user_stories'; parent: 'project_id' } | { table: 'tasks'; parent: 'story_id' };
export const STORIES: Ordered = { table: 'user_stories', parent: 'project_id' };
export const TASKS: Ordered = { table: 'tasks', parent: 'story_id' };

export const nextPosition = (db: DB, o: Ordered, parentId: number) =>
  (stmt(db, `SELECT COALESCE(MAX(position)+1, 0) AS p FROM ${o.table} WHERE ${o.parent}=?`).get(parentId) as { p: number }).p;

/** Put `itemId` at `index` among its siblings and renumber them 0..n-1. Call inside a transaction. */
export function placeAt(db: DB, o: Ordered, parentId: number, itemId: number, index: number) {
  const ids = (stmt(db, `SELECT id FROM ${o.table} WHERE ${o.parent}=? AND id<>? ORDER BY position, id`)
    .all(parentId, itemId) as { id: number }[]).map((r) => r.id);
  ids.splice(Math.min(index, ids.length), 0, itemId);
  const update = stmt(db, `UPDATE ${o.table} SET position=? WHERE id=?`);
  ids.forEach((id, i) => update.run(i, id));
}
