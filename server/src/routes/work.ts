/** User stories, tasks, comments, and cross-project search. */
import { z } from 'zod';
import { publishEvent, stmt, type DB } from '../db.ts';
import { badRequest, forbidden } from '../errors.ts';
import { enqueue } from '../jobs/queue.ts';
import { camel, getComment, getProject, getStory, getTask, nextPosition, placeAt, STORIES, TASKS } from '../repo.ts';
import type { Route } from '../router.ts';
import * as S from '../schemas.ts';
import { updateVersioned } from '../update.ts';

function assertAssignable(db: DB, projectId: number, assigneeId: number | null | undefined) {
  if (assigneeId == null) return;
  if (!stmt(db, 'SELECT 1 FROM project_members WHERE project_id=? AND user_id=?').get(projectId, assigneeId)) {
    throw badRequest('Assignee must be a member of the project');
  }
}

/** Must run in the same transaction as the task write (outbox pattern). */
function queueAssignmentNotice(db: DB, actorId: number, task: { id: number; assigneeId: number | null; version: number }) {
  if (!task.assigneeId || task.assigneeId === actorId) return;
  enqueue(db, 'task.assigned', { taskId: task.id, assigneeId: task.assigneeId, version: task.version },
    { dedupeKey: `task.assigned:${task.id}:${task.version}` });
}

const escapeLike = (q: string) => q.replace(/[\\%_]/g, (c) => `\\${c}`);

export function workRoutes(route: Route) {
  // ---- User stories ----
  route({ method: 'post', path: '/projects/:projectId/stories', tag: 'User stories', summary: 'Add a story to a project',
    status: 201, body: S.storyCreate, response: S.Story },
  ({ db, user, params, body }) => {
    const story = db.transaction(() => {
      const project = getProject(db, params.projectId, user.id);
      const id = Number(stmt(db,
        `INSERT INTO user_stories (project_id,title,description,status,priority,story_points,position)
         VALUES (?,?,?,?,?,?,?)`,
      ).run(project.id, body.title, body.description, body.status, body.priority, body.storyPoints,
        nextPosition(db, STORIES, project.id)).lastInsertRowid);
      return getStory(db, id, user.id);
    }).immediate();
    publishEvent(db, { type: 'project.updated', projectId: story.projectId, entity: 'story' });
    return story;
  });

  route({ method: 'get', path: '/stories/:storyId', tag: 'User stories', summary: 'A story with its tasks',
    response: S.StoryWithTasks },
  ({ db, user, params }) => ({
    ...getStory(db, params.storyId, user.id),
    tasks: stmt(db, 'SELECT * FROM tasks WHERE story_id=? ORDER BY position, id').all(params.storyId).map((r) => camel(r)),
  }));

  route({ method: 'patch', path: '/stories/:storyId', tag: 'User stories', summary: 'Edit a story',
    body: S.storyUpdate, response: S.Story, errors: [409] },
  ({ db, user, params, body }) => {
    getStory(db, params.storyId, user.id);
    updateVersioned(db, 'user_stories', params.storyId,
      { title: 'title', description: 'description', status: 'status', priority: 'priority', storyPoints: 'story_points' }, body);
    const updated = getStory(db, params.storyId, user.id);
    publishEvent(db, { type: 'project.updated', projectId: updated.projectId, entity: 'story' });
    return updated;
  });

  route({ method: 'post', path: '/stories/:storyId/move', tag: 'User stories', summary: 'Reorder within the backlog',
    body: S.storyMove, response: S.Story },
  ({ db, user, params, body }) => {
    const story = db.transaction(() => {
      const s = getStory(db, params.storyId, user.id);
      placeAt(db, STORIES, s.projectId, s.id, body.position);
      return getStory(db, s.id, user.id);
    }).immediate();
    publishEvent(db, { type: 'project.updated', projectId: story.projectId, entity: 'story' });
    return story;
  });

  route({ method: 'delete', path: '/stories/:storyId', tag: 'User stories', summary: 'Delete a story and its tasks' },
  ({ db, user, params }) => {
    const story = getStory(db, params.storyId, user.id);
    stmt(db, 'DELETE FROM user_stories WHERE id=?').run(params.storyId);
    publishEvent(db, { type: 'project.updated', projectId: story.projectId, entity: 'story' });
  });

  // ---- Tasks ----
  route({ method: 'post', path: '/stories/:storyId/tasks', tag: 'Tasks', summary: 'Add a task to a story',
    status: 201, body: S.taskCreate, response: S.Task },
  ({ db, user, params, body }) => {
    const task = db.transaction(() => {
      const story = getStory(db, params.storyId, user.id);
      assertAssignable(db, story.projectId, body.assigneeId);
      const id = Number(stmt(db,
        `INSERT INTO tasks (story_id,title,description,status,priority,assignee_id,due_date,position)
         VALUES (?,?,?,?,?,?,?,?)`,
      ).run(story.id, body.title, body.description, body.status, body.priority, body.assigneeId, body.dueDate,
        nextPosition(db, TASKS, story.id)).lastInsertRowid);
      const created = getTask(db, id, user.id);
      queueAssignmentNotice(db, user.id, created);
      return created;
    }).immediate();
    publishEvent(db, { type: 'project.updated', projectId: task.projectId, entity: 'task' });
    return task;
  });

  route({ method: 'get', path: '/tasks/:taskId', tag: 'Tasks', summary: 'A single task', response: S.Task },
  ({ db, user, params }) => getTask(db, params.taskId, user.id));

  route({ method: 'patch', path: '/tasks/:taskId', tag: 'Tasks', summary: 'Edit a task, change status or assignee',
    body: S.taskUpdate, response: S.Task, errors: [409] },
  ({ db, user, params, body }) => {
    const task = db.transaction(() => {
      const before = getTask(db, params.taskId, user.id);
      assertAssignable(db, before.projectId, body.assigneeId);
      updateVersioned(db, 'tasks', before.id, {
        title: 'title', description: 'description', status: 'status', priority: 'priority',
        assigneeId: 'assignee_id', dueDate: 'due_date',
      }, body);
      const after = getTask(db, before.id, user.id);
      if (after.assigneeId !== before.assigneeId) queueAssignmentNotice(db, user.id, after);
      return after;
    }).immediate();
    publishEvent(db, { type: 'project.updated', projectId: task.projectId, entity: 'task' });
    return task;
  });

  route({ method: 'post', path: '/tasks/:taskId/move', tag: 'Tasks',
    summary: 'Reorder a task or move it to another story in the same project', body: S.taskMove, response: S.Task },
  ({ db, user, params, body }) => {
    const task = db.transaction(() => {
      const t = getTask(db, params.taskId, user.id);
      const target = getStory(db, body.storyId, user.id);
      if (target.projectId !== t.projectId) throw badRequest('Tasks cannot move between projects');
      stmt(db, 'UPDATE tasks SET story_id=? WHERE id=?').run(target.id, t.id);
      placeAt(db, TASKS, target.id, t.id, body.position);
      return getTask(db, t.id, user.id);
    }).immediate();
    publishEvent(db, { type: 'project.updated', projectId: task.projectId, entity: 'task' });
    return task;
  });

  route({ method: 'delete', path: '/tasks/:taskId', tag: 'Tasks', summary: 'Delete a task' },
  ({ db, user, params }) => {
    const task = getTask(db, params.taskId, user.id);
    stmt(db, 'DELETE FROM tasks WHERE id=?').run(params.taskId);
    publishEvent(db, { type: 'project.updated', projectId: task.projectId, entity: 'task' });
  });

  // ---- Comments ----
  const commentSelect = `SELECT c.id, c.task_id, c.user_id, u.name AS author, c.body, c.created_at
    FROM comments c JOIN users u ON u.id=c.user_id`;

  route({ method: 'get', path: '/tasks/:taskId/comments', tag: 'Comments', summary: 'Comments on a task, oldest first',
    query: S.paginationQuery, response: z.array(S.Comment) },
  ({ db, user, params, query, res }) => {
    getTask(db, params.taskId, user.id);
    const total = (stmt(db, 'SELECT COUNT(*) AS n FROM comments WHERE task_id=?').get(params.taskId) as { n: number }).n;
    res.setHeader('X-Total-Count', String(total));
    const limit = query.limit ?? 100;
    const offset = query.offset ?? 0;
    return stmt(db, `${commentSelect} WHERE c.task_id=? ORDER BY c.id LIMIT ? OFFSET ?`)
      .all(params.taskId, limit, offset).map((r) => camel(r));
  });

  route({ method: 'post', path: '/tasks/:taskId/comments', tag: 'Comments', summary: 'Comment on a task',
    status: 201, body: S.commentCreate, response: S.Comment },
  ({ db, user, params, body }) => {
    const { task, comment } = db.transaction(() => {
      const t = getTask(db, params.taskId, user.id);
      const id = Number(stmt(db, 'INSERT INTO comments (task_id,user_id,body) VALUES (?,?,?)')
        .run(t.id, user.id, body.body).lastInsertRowid);
      if (t.assigneeId && t.assigneeId !== user.id) {
        enqueue(db, 'task.commented', { commentId: id }, { dedupeKey: `task.commented:${id}` });
      }
      return { task: t, comment: camel(stmt(db, `${commentSelect} WHERE c.id=?`).get(id)) };
    }).immediate();
    publishEvent(db, { type: 'project.updated', projectId: task.projectId, entity: 'comment' });
    return comment;
  });

  route({ method: 'patch', path: '/comments/:commentId', tag: 'Comments', summary: 'Edit your comment',
    body: S.commentUpdate, response: S.Comment, errors: [403] },
  ({ db, user, params, body }) => {
    const existing = getComment(db, params.commentId, user.id);
    if (existing.userId !== user.id) throw forbidden('Only the author can edit this comment');
    stmt(db, 'UPDATE comments SET body=? WHERE id=?').run(body.body, existing.id);
    publishEvent(db, { type: 'project.updated', projectId: existing.projectId, entity: 'comment' });
    return camel(stmt(db, `${commentSelect} WHERE c.id=?`).get(existing.id));
  });

  route({ method: 'delete', path: '/comments/:commentId', tag: 'Comments', summary: 'Delete a comment (author or project owner)',
    errors: [403] },
  ({ db, user, params }) => {
    const existing = getComment(db, params.commentId, user.id);
    if (existing.userId !== user.id && existing.projectRole !== 'owner') {
      throw forbidden('Only the comment author or a project owner can delete this comment');
    }
    stmt(db, 'DELETE FROM comments WHERE id=?').run(existing.id);
    publishEvent(db, { type: 'project.updated', projectId: existing.projectId, entity: 'comment' });
  });

  // ---- My work & Global search ----
  route({ method: 'get', path: '/me/tasks', tag: 'Tasks', summary: 'Tasks assigned to you across projects',
    query: S.myTasksQuery,
    response: z.array(S.Task.extend({ projectId: z.number(), projectName: z.string(), storyTitle: z.string() })) },
  ({ db, user, query, res }) => {
    const qLike = query.q ? `%${escapeLike(query.q.toLowerCase())}%` : null;
    const args = {
      user: user.id,
      status: query.status ?? null,
      priority: query.priority ?? null,
      projectId: query.projectId ?? null,
      q: qLike,
      limit: query.limit ?? 100,
      offset: query.offset ?? 0,
    };
    const where = `
      WHERE t.assignee_id=@user
        AND (@status IS NULL OR t.status=@status)
        AND (@priority IS NULL OR t.priority=@priority)
        AND (@projectId IS NULL OR p.id=@projectId)
        AND (@q IS NULL OR LOWER(t.title) LIKE @q ESCAPE '\\' OR LOWER(t.description) LIKE @q ESCAPE '\\' OR LOWER(s.title) LIKE @q ESCAPE '\\')
    `;
    const total = (stmt(db,
      `SELECT COUNT(*) AS n FROM tasks t
       JOIN user_stories s ON s.id=t.story_id JOIN projects p ON p.id=s.project_id
       JOIN project_members m ON m.project_id=p.id AND m.user_id=@user
       ${where}`,
    ).get(args) as { n: number }).n;
    res.setHeader('X-Total-Count', String(total));

    return stmt(db,
      `SELECT t.*, s.project_id, s.title AS story_title, p.name AS project_name
       FROM tasks t JOIN user_stories s ON s.id=t.story_id JOIN projects p ON p.id=s.project_id
       JOIN project_members m ON m.project_id=p.id AND m.user_id=@user
       ${where}
       ORDER BY t.status='done', t.due_date IS NULL, t.due_date, t.id
       LIMIT @limit OFFSET @offset`,
    ).all(args).map((r) => camel(r));
  });

  route({ method: 'get', path: '/search', tag: 'Projects', summary: 'Search projects, user stories, and tasks you can access',
    query: S.searchQuery, response: S.SearchResults },
  ({ db, user, query }) => {
    const pattern = `%${escapeLike(query.q.toLowerCase())}%`;
    const limit = query.limit ?? 10;
    const projectId = query.projectId ?? null;

    const projects = projectId ? [] : stmt(db,
      `SELECT p.id, p.name, p.description, p.status
       FROM projects p JOIN project_members m ON m.project_id=p.id AND m.user_id=?
       WHERE LOWER(p.name) LIKE ? ESCAPE '\\' OR LOWER(p.description) LIKE ? ESCAPE '\\'
       ORDER BY p.status, p.id DESC LIMIT ?`,
    ).all(user.id, pattern, pattern, limit).map((r) => camel(r));

    const stories = stmt(db,
      `SELECT s.id, s.project_id, p.name AS project_name, s.title, s.status, s.priority
       FROM user_stories s
       JOIN projects p ON p.id=s.project_id
       JOIN project_members m ON m.project_id=p.id AND m.user_id=?
       WHERE (? IS NULL OR s.project_id=?)
         AND (LOWER(s.title) LIKE ? ESCAPE '\\' OR LOWER(s.description) LIKE ? ESCAPE '\\')
       ORDER BY s.updated_at DESC, s.id DESC LIMIT ?`,
    ).all(user.id, projectId, projectId, pattern, pattern, limit).map((r) => camel(r));

    const tasks = stmt(db,
      `SELECT t.id, t.story_id, s.project_id, p.name AS project_name, s.title AS story_title,
              t.title, t.status, t.priority, t.due_date
       FROM tasks t
       JOIN user_stories s ON s.id=t.story_id
       JOIN projects p ON p.id=s.project_id
       JOIN project_members m ON m.project_id=p.id AND m.user_id=?
       WHERE (? IS NULL OR s.project_id=?)
         AND (LOWER(t.title) LIKE ? ESCAPE '\\' OR LOWER(t.description) LIKE ? ESCAPE '\\')
       ORDER BY t.status='done', t.updated_at DESC, t.id DESC LIMIT ?`,
    ).all(user.id, projectId, projectId, pattern, pattern, limit).map((r) => camel(r));

    return { projects, stories, tasks };
  });
}
