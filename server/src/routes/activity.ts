/** Background work: reports, notifications, and derived project activity history. */
import { z } from 'zod';
import { nowIso, publishEvent, stmt, type DB } from '../db.ts';
import { conflict, notFound } from '../errors.ts';
import { enqueue } from '../jobs/queue.ts';
import { camel, getProject } from '../repo.ts';
import type { Route } from '../router.ts';
import * as S from '../schemas.ts';

const reportSelect = `
  SELECT r.id, r.project_id, r.status, r.result, r.error, r.created_at, r.completed_at,
    COALESCE((SELECT MAX(j.attempts) FROM jobs j WHERE j.dedupe_key = 'report:' || r.id), 0) AS attempts
  FROM reports r`;
const toReport = (row: any) => camel({ ...row, result: row.result ? JSON.parse(row.result) : null });

function findReport(db: DB, reportId: number, userId: number) {
  const row = stmt(db,
    `${reportSelect} JOIN project_members m ON m.project_id=r.project_id AND m.user_id=? WHERE r.id=?`,
  ).get(userId, reportId);
  if (!row) throw notFound('Report');
  return toReport(row);
}

const queueReport = (db: DB, reportId: number) =>
  enqueue(db, 'report.generate', { reportId }, { dedupeKey: `report:${reportId}`, maxAttempts: 4 });

export function activityRoutes(route: Route) {
  route({ method: 'post', path: '/projects/:projectId/reports', tag: 'Reports',
    summary: 'Request a progress report (generated in the background)', status: 202, response: S.Report },
  ({ db, user, params, res }) => {
    const report = db.transaction(() => {
      const project = getProject(db, params.projectId, user.id);
      // One report in flight per project: repeated clicks return the same one.
      const pending = stmt(db, "SELECT id FROM reports WHERE project_id=? AND status='queued'").get(project.id) as
        { id: number } | undefined;
      const id = pending?.id ?? Number(stmt(db, 'INSERT INTO reports (project_id,requested_by) VALUES (?,?)')
        .run(project.id, user.id).lastInsertRowid);
      if (!pending) queueReport(db, id);
      res.location(`/api/reports/${id}`);
      return findReport(db, id, user.id);
    }).immediate();
    publishEvent(db, { type: 'report.updated', projectId: params.projectId, reportId: report.id });
    return report;
  });

  route({ method: 'get', path: '/projects/:projectId/reports', tag: 'Reports', summary: 'Project reports (paginated)',
    query: S.paginationQuery, response: z.array(S.Report) },
  ({ db, user, params, query, res }) => {
    getProject(db, params.projectId, user.id);
    const total = (stmt(db, 'SELECT COUNT(*) AS n FROM reports WHERE project_id=?').get(params.projectId) as { n: number }).n;
    res.setHeader('X-Total-Count', String(total));
    const limit = query.limit ?? 20;
    const offset = query.offset ?? 0;
    return stmt(db, `${reportSelect} WHERE r.project_id=? ORDER BY r.id DESC LIMIT ? OFFSET ?`)
      .all(params.projectId, limit, offset).map(toReport);
  });

  route({ method: 'get', path: '/reports/:reportId', tag: 'Reports', summary: 'Poll one report', response: S.Report },
  ({ db, user, params }) => findReport(db, params.reportId, user.id));

  route({ method: 'post', path: '/reports/:reportId/retry', tag: 'Reports', summary: 'Retry a failed report',
    status: 202, response: S.Report, errors: [409] },
  ({ db, user, params }) => {
    const report = db.transaction(() => {
      const current = findReport(db, params.reportId, user.id);
      if (current.status !== 'failed') throw conflict('Only failed reports can be retried');
      stmt(db, "UPDATE reports SET status='queued', error=NULL, completed_at=NULL WHERE id=?").run(current.id);
      stmt(db, 'DELETE FROM jobs WHERE dedupe_key=?').run(`report:${current.id}`);
      queueReport(db, current.id);
      return findReport(db, current.id, user.id);
    }).immediate();
    publishEvent(db, { type: 'report.updated', projectId: report.projectId, reportId: report.id });
    return report;
  });

  route({ method: 'get', path: '/projects/:projectId/activity', tag: 'Projects',
    summary: 'Project activity timeline derived from stories, tasks, comments, and reports',
    query: S.activityQuery, response: z.array(S.ActivityItem) },
  ({ db, user, params, query, res }) => {
    getProject(db, params.projectId, user.id);
    const kind = query.kind ?? 'all';
    const limit = query.limit ?? 30;
    const offset = query.offset ?? 0;
    const baseUnion = `
      SELECT 'story' AS kind, s.id, s.title,
             'Story ' || REPLACE(s.status, '_', ' ') || ' (v' || s.version || ')' AS detail,
             NULL AS actor, s.updated_at AS ts
      FROM user_stories s WHERE s.project_id = @projectId
      UNION ALL
      SELECT 'task' AS kind, t.id, t.title,
             'Task ' || REPLACE(t.status, '_', ' ') || COALESCE(' · ' || u.name, '') AS detail,
             u.name AS actor, t.updated_at AS ts
      FROM tasks t
      JOIN user_stories s ON s.id = t.story_id
      LEFT JOIN users u ON u.id = t.assignee_id
      WHERE s.project_id = @projectId
      UNION ALL
      SELECT 'comment' AS kind, c.id, t.title,
             SUBSTR(c.body, 1, 140) AS detail,
             u.name AS actor, c.created_at AS ts
      FROM comments c
      JOIN tasks t ON t.id = c.task_id
      JOIN user_stories s ON s.id = t.story_id
      JOIN users u ON u.id = c.user_id
      WHERE s.project_id = @projectId
      UNION ALL
      SELECT 'report' AS kind, r.id, 'Progress report #' || r.id AS title,
             'Report ' || r.status AS detail,
             u.name AS actor, COALESCE(r.completed_at, r.created_at) AS ts
      FROM reports r
      LEFT JOIN users u ON u.id = r.requested_by
      WHERE r.project_id = @projectId
    `;
    const whereKind = kind === 'all' ? '' : 'WHERE kind = @kind';
    const total = (stmt(db, `SELECT COUNT(*) AS n FROM (${baseUnion}) ${whereKind}`)
      .get({ projectId: params.projectId, kind }) as { n: number }).n;
    res.setHeader('X-Total-Count', String(total));

    return stmt(db,
      `SELECT kind, id, title, detail, actor, ts
       FROM (${baseUnion})
       ${whereKind}
       ORDER BY ts DESC, id DESC
       LIMIT @limit OFFSET @offset`,
    ).all({ projectId: params.projectId, kind, limit, offset }) as any[];
  });

  route({ method: 'get', path: '/notifications', tag: 'Notifications', summary: 'Your notifications (paginated)',
    query: S.paginationQuery,
    response: z.object({ unread: z.number(), total: z.number(), items: z.array(S.Notification) }) },
  ({ db, user, query }) => {
    const limit = query.limit ?? 30;
    const offset = query.offset ?? 0;
    const counts = stmt(db,
      `SELECT COUNT(*) AS total, COALESCE(SUM(read_at IS NULL), 0) AS unread
       FROM notifications WHERE user_id=?`,
    ).get(user.id) as { total: number; unread: number };
    const items = stmt(db,
      'SELECT id, project_id, message, read_at, created_at FROM notifications WHERE user_id=? ORDER BY id DESC LIMIT ? OFFSET ?',
    ).all(user.id, limit, offset).map((r) => camel(r));
    return { unread: counts.unread, total: counts.total, items };
  });

  route({ method: 'post', path: '/notifications/read-all', tag: 'Notifications', summary: 'Mark all as read' },
  ({ db, user }) => {
    stmt(db, 'UPDATE notifications SET read_at=? WHERE user_id=? AND read_at IS NULL').run(nowIso(), user.id);
    publishEvent(db, { type: 'notification.created', userId: user.id, projectId: 0 });
  });
}
