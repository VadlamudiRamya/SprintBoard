import { test } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../src/app.ts';
import { openDatabase } from '../src/db.ts';
import { handlers } from '../src/jobs/handlers.ts';
import { processNext } from '../src/jobs/queue.ts';

async function setup() {
  const db = openDatabase(':memory:');
  const { app } = createApp(db, { authRateLimit: 1000 });
  const signUp = async (name: string) => {
    const agent = request.agent(app);
    const res = await agent.post('/api/auth/register')
      .send({ name, email: `${name}@example.com`, password: 'long-enough-password' }).expect(201);
    return { agent, id: res.body.id as number };
  };
  const owner = await signUp('owner');
  const dev = await signUp('dev');
  const outsider = await signUp('outsider');
  const project = (await owner.agent.post('/api/projects').send({ name: 'Portal' }).expect(201)).body;
  await owner.agent.post(`/api/projects/${project.id}/members`).send({ email: 'dev@example.com' }).expect(201);
  const story = (await owner.agent.post(`/api/projects/${project.id}/stories`).send({ title: 'Login' }).expect(201)).body;
  const drain = () => { while (processNext(db, handlers, new Date(Date.now() + 1000))); };
  return { db, app, owner, dev, outsider, project, story, drain };
}

test('hierarchy is returned as Project → User Story → Task', async () => {
  const { owner, project, story } = await setup();
  await owner.agent.post(`/api/stories/${story.id}/tasks`).send({ title: 'Form' }).expect(201);
  const tree = (await owner.agent.get(`/api/projects/${project.id}/hierarchy`).expect(200)).body;
  assert.equal(tree.stories[0].title, 'Login');
  assert.equal(tree.stories[0].tasks[0].title, 'Form');
});

test('requires sign-in and hides other teams’ data', async () => {
  const { app, outsider, project, story } = await setup();
  await request(app).get('/api/projects').expect(401);
  await outsider.agent.get(`/api/projects/${project.id}`).expect(404);
  await outsider.agent.patch(`/api/stories/${story.id}`).send({ version: 1, title: 'x' }).expect(404);
  await outsider.agent.post(`/api/stories/${story.id}/tasks`).send({ title: 'x' }).expect(404);
});

test('only owners manage the project', async () => {
  const { dev, project } = await setup();
  await dev.agent.delete(`/api/projects/${project.id}`).expect(403);
});

test('validates input, assignees and origin', async () => {
  const { owner, outsider, story } = await setup();
  const url = `/api/stories/${story.id}/tasks`;
  await owner.agent.post(url).send({ title: '  ' }).expect(400);
  await owner.agent.post(url).send({ title: 'x', isAdmin: true }).expect(400);
  await owner.agent.post(url).send({ title: 'x', dueDate: '2026-02-30' }).expect(400);
  await owner.agent.post(url).send({ title: 'x', assigneeId: outsider.id }).expect(400);
  await owner.agent.post(url).set('Origin', 'https://evil.example').send({ title: 'x' }).expect(403);
});

test('stale versions are rejected with 409', async () => {
  const { owner, dev, story } = await setup();
  await owner.agent.patch(`/api/stories/${story.id}`).send({ version: 1, status: 'todo' }).expect(200);
  await dev.agent.patch(`/api/stories/${story.id}`).send({ version: 1, status: 'done' }).expect(409);
});

test('tasks can be reordered and moved between stories', async () => {
  const { owner, project, story } = await setup();
  const other = (await owner.agent.post(`/api/projects/${project.id}/stories`).send({ title: 'B' }).expect(201)).body;
  const add = async (title: string) =>
    (await owner.agent.post(`/api/stories/${story.id}/tasks`).send({ title }).expect(201)).body;
  const [a, , c] = [await add('a'), await add('b'), await add('c')];
  await owner.agent.post(`/api/tasks/${c.id}/move`).send({ storyId: story.id, position: 0 }).expect(200);
  await owner.agent.post(`/api/tasks/${a.id}/move`).send({ storyId: other.id, position: 0 }).expect(200);
  const tree = (await owner.agent.get(`/api/projects/${project.id}/hierarchy`)).body;
  assert.deepEqual(tree.stories[0].tasks.map((t: any) => t.title), ['c', 'b']);
  assert.deepEqual(tree.stories[1].tasks.map((t: any) => t.title), ['a']);
});

test('deleting a project cascades to stories and tasks', async () => {
  const { db, owner, project, story } = await setup();
  await owner.agent.post(`/api/stories/${story.id}/tasks`).send({ title: 't' }).expect(201);
  await owner.agent.delete(`/api/projects/${project.id}`).expect(204);
  assert.deepEqual(db.prepare('SELECT COUNT(*) AS n FROM tasks').get(), { n: 0 });
});

test('assigning a task notifies the assignee in the background', async () => {
  const { owner, dev, story, drain } = await setup();
  await owner.agent.post(`/api/stories/${story.id}/tasks`).send({ title: 'API', assigneeId: dev.id }).expect(201);
  assert.equal((await dev.agent.get('/api/notifications')).body.unread, 0);
  drain();
  const { body } = await dev.agent.get('/api/notifications');
  assert.equal(body.unread, 1);
  assert.match(body.items[0].message, /assigned "API"/);
});

test('reports are generated asynchronously', async () => {
  const { owner, project, drain } = await setup();
  const first = await owner.agent.post(`/api/projects/${project.id}/reports`).expect(202);
  assert.equal(first.body.status, 'queued');
  const again = await owner.agent.post(`/api/projects/${project.id}/reports`).expect(202);
  assert.equal(again.body.id, first.body.id, 'duplicate requests share one report');
  drain();
  const done = (await owner.agent.get(`/api/reports/${first.body.id}`)).body;
  assert.equal(done.status, 'ready');
  assert.equal(done.result.stories.total, 1);
});

test('members can comment and the assignee is notified', async () => {
  const { owner, dev, outsider, story, drain } = await setup();
  const task = (await owner.agent.post(`/api/stories/${story.id}/tasks`)
    .send({ title: 'API', assigneeId: dev.id }).expect(201)).body;
  await owner.agent.post(`/api/tasks/${task.id}/comments`).send({ body: 'Please check' }).expect(201);
  await outsider.agent.get(`/api/tasks/${task.id}/comments`).expect(404);
  drain();
  assert.equal((await dev.agent.get(`/api/tasks/${task.id}/comments`)).body[0].body, 'Please check');
  const notes = (await dev.agent.get('/api/notifications')).body.items.map((n: any) => n.message);
  assert.ok(notes.some((m: string) => m.includes('commented on "API"')));
});

test('comments can be edited by author and deleted by author or owner', async () => {
  const { owner, dev, outsider, story } = await setup();
  const task = (await owner.agent.post(`/api/stories/${story.id}/tasks`).send({ title: 'API' }).expect(201)).body;
  const comment = (await dev.agent.post(`/api/tasks/${task.id}/comments`).send({ body: 'Draft' }).expect(201)).body;

  await outsider.agent.patch(`/api/comments/${comment.id}`).send({ body: 'Hack' }).expect(404);
  await owner.agent.patch(`/api/comments/${comment.id}`).send({ body: 'Nope' }).expect(403);

  const edited = (await dev.agent.patch(`/api/comments/${comment.id}`).send({ body: 'Updated' }).expect(200)).body;
  assert.equal(edited.body, 'Updated');

  // Owner can moderate/delete another member's comment
  await owner.agent.delete(`/api/comments/${comment.id}`).expect(204);
  const list = (await dev.agent.get(`/api/tasks/${task.id}/comments`).expect(200)).body;
  assert.equal(list.length, 0);
});

test('activity timeline, search, pagination, and my-work filters respect project access', async () => {
  const { owner, dev, outsider, project, story } = await setup();
  const task = (await owner.agent.post(`/api/stories/${story.id}/tasks`)
    .send({ title: 'Searchable Auth Task', priority: 'high', assigneeId: dev.id }).expect(201)).body;
  await dev.agent.post(`/api/tasks/${task.id}/comments`).send({ body: 'Working on auth' }).expect(201);

  const act = await owner.agent.get(`/api/projects/${project.id}/activity?kind=all&limit=10`).expect(200);
  assert.ok(act.body.length >= 3);
  assert.ok(Number(act.headers['x-total-count']) >= 3);

  const searchDev = (await dev.agent.get('/api/search?q=Auth').expect(200)).body;
  assert.equal(searchDev.tasks.length, 1);
  assert.equal(searchDev.tasks[0].title, 'Searchable Auth Task');

  const searchOutsider = (await outsider.agent.get('/api/search?q=Auth').expect(200)).body;
  assert.equal(searchOutsider.tasks.length, 0);

  const myTasks = await dev.agent.get(`/api/me/tasks?priority=high&q=Auth&projectId=${project.id}`).expect(200);
  assert.equal(myTasks.body.length, 1);
  assert.equal(myTasks.headers['x-total-count'], '1');
});

test('sprint completion summarizes done stories, moves unfinished to backlog, and queues a report', async () => {
  const { owner, project, story } = await setup();
  // Move initial story to done (3 pts) and create an in-progress story (5 pts)
  await owner.agent.patch(`/api/stories/${story.id}`).send({ version: 1, status: 'done', storyPoints: 3 }).expect(200);
  const wip = (await owner.agent.post(`/api/projects/${project.id}/stories`)
    .send({ title: 'WIP Story', status: 'in_progress', storyPoints: 5 }).expect(201)).body;

  const result = (await owner.agent.post(`/api/projects/${project.id}/sprint/complete`)
    .send({ action: 'move_unfinished_to_backlog', generateReport: true }).expect(200)).body;

  assert.equal(result.completedStories, 1);
  assert.equal(result.completedPoints, 3);
  assert.equal(result.movedToBacklog, 1);
  assert.ok(result.reportId > 0);

  const wipAfter = (await owner.agent.get(`/api/stories/${wip.id}`).expect(200)).body;
  assert.equal(wipAfter.status, 'backlog');
});

test('live SSE endpoint enforces auth and delivers project.updated events', async () => {
  const { app, owner, project, story } = await setup();
  await request(app).get('/api/events').expect(401);

  const server = app.listen(0);
  const port = (server.address() as any).port;
  try {
    // Sign in directly against the ephemeral server to get cookie
    const loginRes = await fetch(`http://127.0.0.1:${port}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'owner@example.com', password: 'long-enough-password' }),
    });
    assert.equal(loginRes.status, 200);
    const cookie = loginRes.headers.get('set-cookie')!.split(';')[0];

    const ctrl = new AbortController();
    const sseRes = await fetch(`http://127.0.0.1:${port}/api/events?projectId=${project.id}`, {
      headers: { Cookie: cookie },
      signal: ctrl.signal,
    });
    assert.equal(sseRes.status, 200);

    const reader = sseRes.body!.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    // Wait for initial connected event
    while (!buffer.includes('event: connected')) {
      const { value } = await reader.read();
      buffer += decoder.decode(value, { stream: true });
    }

    // Trigger a mutation and verify SSE delivery
    await owner.agent.post(`/api/stories/${story.id}/tasks`).send({ title: 'Live Task' }).expect(201);
    while (!buffer.includes('event: project.updated')) {
      const { value } = await reader.read();
      buffer += decoder.decode(value, { stream: true });
    }
    assert.match(buffer, /"entity":"task"/);
    ctrl.abort();
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
