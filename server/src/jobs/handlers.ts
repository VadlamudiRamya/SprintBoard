import { nowIso, publishEvent, stmt, type DB } from '../db.ts';
import { enqueue, type Registry } from './queue.ts';

function notify(db: DB, userId: number, projectId: number, message: string, dedupeKey: string) {
  const { changes } = stmt(db,
    `INSERT INTO notifications (user_id, project_id, message, dedupe_key) VALUES (?,?,?,?)
     ON CONFLICT(dedupe_key) DO NOTHING`,
  ).run(userId, projectId, message, dedupeKey);
  if (changes > 0) publishEvent(db, { type: 'notification.created', userId, projectId });
}

const taskWithProject = `
  SELECT t.*, s.project_id, p.name AS project_name FROM tasks t
  JOIN user_stories s ON s.id = t.story_id JOIN projects p ON p.id = s.project_id`;

export function buildReport(db: DB, projectId: number, today: string) {
  const stories = stmt(db,
    'SELECT status, COUNT(*) AS count, COALESCE(SUM(story_points),0) AS points FROM user_stories WHERE project_id=? GROUP BY status',
  ).all(projectId) as { status: string; count: number; points: number }[];
  const tasks = stmt(db, `${taskWithProject} WHERE s.project_id=?`).all(projectId) as any[];
  const byStatus: Record<string, number> = { todo: 0, in_progress: 0, blocked: 0, done: 0 };
  const byAssignee = new Map<number, { open: number; done: number }>();
  let unassigned = 0;
  const overdue: { id: number; title: string; dueDate: string }[] = [];

  for (const t of tasks) {
    byStatus[t.status] = (byStatus[t.status] ?? 0) + 1;
    if (t.status !== 'done') {
      if (!t.assignee_id) unassigned++;
      if (t.due_date && t.due_date < today) overdue.push({ id: t.id, title: t.title, dueDate: t.due_date });
    }
    if (t.assignee_id) {
      let entry = byAssignee.get(t.assignee_id);
      if (!entry) {
        entry = { open: 0, done: 0 };
        byAssignee.set(t.assignee_id, entry);
      }
      if (t.status === 'done') entry.done++;
      else entry.open++;
    }
  }

  const members = stmt(db,
    `SELECT u.id, u.name FROM project_members m JOIN users u ON u.id=m.user_id WHERE m.project_id=? ORDER BY u.name`,
  ).all(projectId) as { id: number; name: string }[];
  return {
    generatedFor: today,
    stories: {
      total: stories.reduce((n, s) => n + s.count, 0),
      totalPoints: stories.reduce((n, s) => n + s.points, 0),
      donePoints: stories.find((s) => s.status === 'done')?.points ?? 0,
      byStatus: Object.fromEntries(stories.map((s) => [s.status, s.count])),
    },
    tasks: {
      total: tasks.length,
      byStatus,
      completionPercent: tasks.length ? Math.round((byStatus.done / tasks.length) * 100) : 0,
      unassigned,
      overdue,
    },
    workload: members.map((m) => {
      const counts = byAssignee.get(m.id);
      return { name: m.name, open: counts?.open ?? 0, done: counts?.done ?? 0 };
    }),
  };
}

const demoFailed = new Set<number>();

export const handlers: Registry = {
  'task.assigned': {
    run(db, { taskId, assigneeId, version }: { taskId: number; assigneeId: number; version: number }) {
      const task = stmt(db, `${taskWithProject} WHERE t.id=?`).get(taskId) as any;
      // The task may have been deleted or reassigned since the job was queued.
      if (!task || task.assignee_id !== assigneeId) return;
      notify(db, assigneeId, task.project_id,
        `You were assigned "${task.title}" in ${task.project_name}`, `assigned:${taskId}:${version}`);
    },
  },

  'task.commented': {
    run(db, { commentId }: { commentId: number }) {
      const row = stmt(db,
        `SELECT t.title, t.assignee_id, s.project_id, u.name AS author, c.user_id FROM comments c
         JOIN tasks t ON t.id=c.task_id JOIN user_stories s ON s.id=t.story_id JOIN users u ON u.id=c.user_id
         WHERE c.id=?`,
      ).get(commentId) as any;
      if (!row?.assignee_id || row.assignee_id === row.user_id) return;
      notify(db, row.assignee_id, row.project_id, `${row.author} commented on "${row.title}"`, `comment:${commentId}`);
    },
  },

  'reminders.scan': {
    run(db, { today }: { today: string }) {
      const tomorrow = new Date(Date.parse(today) + 86_400_000).toISOString().slice(0, 10);
      const due = stmt(db,
        `${taskWithProject} WHERE t.status <> 'done' AND t.assignee_id IS NOT NULL
         AND t.due_date IS NOT NULL AND t.due_date <= ? AND p.status = 'active'`,
      ).all(tomorrow) as any[];
      for (const t of due) {
        const when = t.due_date < today ? 'is overdue' : t.due_date === today ? 'is due today' : 'is due tomorrow';
        notify(db, t.assignee_id, t.project_id, `"${t.title}" ${when} (${t.project_name})`,
          `reminder:${t.id}:${t.assignee_id}:${today}`);
      }
      const weekAgo = new Date(Date.parse(today) - 7 * 86_400_000).toISOString();
      stmt(db, "DELETE FROM jobs WHERE status='succeeded' AND finished_at < ?").run(weekAgo);
    },
  },

  'report.generate': {
    run(db, { reportId }: { reportId: number }) {
      const report = stmt(db, 'SELECT * FROM reports WHERE id=?').get(reportId) as any;
      if (!report) return;
      // Demo switch: fail the first attempt of every report so the retry path can be seen.
      if (process.env.DEMO_FAIL_REPORTS === 'true' && !demoFailed.has(reportId)) {
        demoFailed.add(reportId);
        throw new Error('Simulated failure (DEMO_FAIL_REPORTS)');
      }
      const result = buildReport(db, report.project_id, nowIso().slice(0, 10));
      stmt(db, "UPDATE reports SET status='ready', result=?, completed_at=? WHERE id=?")
        .run(JSON.stringify(result), nowIso(), reportId);
      if (report.requested_by) {
        notify(db, report.requested_by, report.project_id, 'Your project report is ready', `report:${reportId}`);
      }
      publishEvent(db, { type: 'report.updated', projectId: report.project_id, reportId });
    },
    onGiveUp(db, { reportId }: { reportId: number }) {
      const report = stmt(db, 'SELECT project_id FROM reports WHERE id=?').get(reportId) as { project_id: number } | undefined;
      stmt(db, "UPDATE reports SET status='failed', error=?, completed_at=? WHERE id=?")
        .run('Report generation failed after several attempts', nowIso(), reportId);
      if (report) publishEvent(db, { type: 'report.updated', projectId: report.project_id, reportId });
    },
  },
};

/** Queue today's reminder scan. The dedupe key makes repeated calls harmless. */
export function scheduleReminderScan(db: DB, now = new Date()) {
  const today = now.toISOString().slice(0, 10);
  enqueue(db, 'reminders.scan', { today }, { dedupeKey: `reminders.scan:${today}:${now.getUTCHours()}` });
}
