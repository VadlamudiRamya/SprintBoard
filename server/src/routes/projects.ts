import { z } from 'zod';
import { nowIso, publishEvent, stmt } from '../db.ts';
import { badRequest, conflict, forbidden, notFound } from '../errors.ts';
import { enqueue } from '../jobs/queue.ts';
import { camel, getProject, listMembers } from '../repo.ts';
import type { Route } from '../router.ts';
import * as S from '../schemas.ts';
import { updateVersioned } from '../update.ts';

const requireOwner = (project: { role: string }) => {
  if (project.role !== 'owner') throw forbidden('Only a project owner can do this');
};

export function projectRoutes(route: Route) {
  route({ method: 'get', path: '/projects', tag: 'Projects', summary: 'Projects you belong to, with task progress',
    response: z.array(S.Project.extend({ taskCount: z.number(), doneCount: z.number() })) },
  ({ db, user }) => stmt(db,
    `WITH counts AS (
       SELECT s.project_id,
              COUNT(t.id) AS task_count,
              COALESCE(SUM(t.status='done'), 0) AS done_count
       FROM user_stories s
       JOIN project_members m ON m.project_id = s.project_id AND m.user_id = ?
       LEFT JOIN tasks t ON t.story_id = s.id
       GROUP BY s.project_id
     )
     SELECT p.*, m.role,
            COALESCE(c.task_count, 0) AS task_count,
            COALESCE(c.done_count, 0) AS done_count
     FROM projects p
     JOIN project_members m ON m.project_id = p.id AND m.user_id = ?
     LEFT JOIN counts c ON c.project_id = p.id
     ORDER BY p.status, p.id DESC`,
  ).all(user.id, user.id).map((r) => camel(r)));

  route({ method: 'post', path: '/projects', tag: 'Projects', summary: 'Create a project (you become owner)',
    status: 201, body: S.projectCreate, response: S.Project },
  ({ db, user, body }) => db.transaction(() => {
    const id = Number(stmt(db, 'INSERT INTO projects (name,description) VALUES (?,?)')
      .run(body.name, body.description).lastInsertRowid);
    stmt(db, "INSERT INTO project_members (project_id,user_id,role) VALUES (?,?,'owner')").run(id, user.id);
    return getProject(db, id, user.id);
  })());

  route({ method: 'get', path: '/projects/:projectId', tag: 'Projects', summary: 'Project with its members',
    response: S.ProjectDetail },
  ({ db, user, params }) => ({
    ...getProject(db, params.projectId, user.id),
    members: listMembers(db, params.projectId),
  }));

  route({ method: 'get', path: '/projects/:projectId/hierarchy', tag: 'Projects',
    summary: 'Full Project → User Story → Task tree', response: S.Hierarchy },
  ({ db, user, params }) => {
    const project = getProject(db, params.projectId, user.id);
    const stories = stmt(db, 'SELECT * FROM user_stories WHERE project_id=? ORDER BY position, id')
      .all(project.id).map((r) => camel(r));
    const tasks = stmt(db,
      `SELECT t.* FROM tasks t JOIN user_stories s ON s.id=t.story_id WHERE s.project_id=? ORDER BY t.position, t.id`,
    ).all(project.id).map((r) => camel(r));
    const byStory = Map.groupBy(tasks, (t: any) => t.storyId);
    return {
      ...project,
      members: listMembers(db, project.id),
      stories: stories.map((s: any) => ({ ...s, tasks: byStory.get(s.id) ?? [] })),
    };
  });

  route({ method: 'patch', path: '/projects/:projectId', tag: 'Projects', summary: 'Edit or archive a project (owner)',
    body: S.projectUpdate, response: S.Project, errors: [403, 409] },
  ({ db, user, params, body }) => {
    requireOwner(getProject(db, params.projectId, user.id));
    updateVersioned(db, 'projects', params.projectId,
      { name: 'name', description: 'description', status: 'status' }, body);
    const updated = getProject(db, params.projectId, user.id);
    publishEvent(db, { type: 'project.updated', projectId: updated.id, entity: 'project' });
    return updated;
  });

  route({ method: 'delete', path: '/projects/:projectId', tag: 'Projects',
    summary: 'Delete a project and everything in it (owner)', errors: [403] },
  ({ db, user, params }) => {
    requireOwner(getProject(db, params.projectId, user.id));
    stmt(db, 'DELETE FROM projects WHERE id=?').run(params.projectId);
    publishEvent(db, { type: 'project.updated', projectId: params.projectId, entity: 'project' });
  });

  route({ method: 'post', path: '/projects/:projectId/sprint/complete', tag: 'Projects',
    summary: 'Complete the active sprint, optionally returning unfinished stories to backlog',
    body: S.sprintCompleteBody, response: S.SprintCompleteResult },
  ({ db, user, params, body }) => db.transaction(() => {
    const project = getProject(db, params.projectId, user.id);
    const stats = stmt(db,
      `SELECT
         COALESCE(SUM(status = 'done'), 0) AS completed_stories,
         COALESCE(SUM(CASE WHEN status = 'done' THEN COALESCE(story_points, 0) ELSE 0 END), 0) AS completed_points
       FROM user_stories WHERE project_id=?`,
    ).get(project.id) as { completed_stories: number; completed_points: number };

    let movedToBacklog = 0;
    if (body.action === 'move_unfinished_to_backlog') {
      const res = stmt(db,
        `UPDATE user_stories
         SET status='backlog', version=version+1, updated_at=?
         WHERE project_id=? AND status IN ('todo','in_progress','review')`,
      ).run(nowIso(), project.id);
      movedToBacklog = res.changes;
    }

    let reportId: number | null = null;
    if (body.generateReport) {
      const pending = stmt(db, "SELECT id FROM reports WHERE project_id=? AND status='queued'").get(project.id) as
        { id: number } | undefined;
      reportId = pending?.id ?? Number(stmt(db, 'INSERT INTO reports (project_id,requested_by) VALUES (?,?)')
        .run(project.id, user.id).lastInsertRowid);
      if (!pending) enqueue(db, 'report.generate', { reportId }, { dedupeKey: `report:${reportId}`, maxAttempts: 4 });
    }

    publishEvent(db, { type: 'project.updated', projectId: project.id, entity: 'sprint' });
    return {
      completedStories: stats.completed_stories,
      completedPoints: stats.completed_points,
      movedToBacklog,
      reportId,
    };
  }).immediate());

  route({ method: 'post', path: '/projects/:projectId/members', tag: 'Members',
    summary: 'Add a registered user by email (owner)', status: 201, body: S.memberAdd, response: S.ProjectDetail,
    errors: [403, 409] },
  ({ db, user, params, body }) => {
    const project = getProject(db, params.projectId, user.id);
    requireOwner(project);
    const target = stmt(db, 'SELECT id FROM users WHERE email=?').get(body.email) as { id: number } | undefined;
    if (!target) throw notFound('User with that email');
    const { changes } = stmt(db, 'INSERT OR IGNORE INTO project_members (project_id,user_id) VALUES (?,?)')
      .run(project.id, target.id);
    if (!changes) throw conflict('Already a member');
    publishEvent(db, { type: 'project.updated', projectId: project.id, entity: 'member' });
    return { ...project, members: listMembers(db, project.id) };
  });

  route({ method: 'delete', path: '/projects/:projectId/members/:userId', tag: 'Members',
    summary: 'Remove a member (owner) or leave a project; their tasks are unassigned', errors: [400, 403] },
  ({ db, user, params }) => {
    const project = getProject(db, params.projectId, user.id);
    if (params.userId !== user.id) requireOwner(project);
    const members = listMembers(db, project.id);
    const target = members.find((m) => m.id === params.userId);
    if (!target) throw notFound('Member');
    if (target.role === 'owner' && members.filter((m) => m.role === 'owner').length === 1) {
      throw badRequest('A project must keep at least one owner');
    }
    db.transaction(() => {
      stmt(db,
        `UPDATE tasks SET assignee_id=NULL, version=version+1, updated_at=?
         WHERE assignee_id=? AND story_id IN (SELECT id FROM user_stories WHERE project_id=?)`,
      ).run(nowIso(), target.id, project.id);
      stmt(db, 'DELETE FROM project_members WHERE project_id=? AND user_id=?').run(project.id, target.id);
      stmt(db, 'DELETE FROM notifications WHERE project_id=? AND user_id=?').run(project.id, target.id);
    })();
    publishEvent(db, { type: 'project.updated', projectId: project.id, entity: 'member' });
  });
}
