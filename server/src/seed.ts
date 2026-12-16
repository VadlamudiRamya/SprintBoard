/** Demo data. Refuses to run in production or on a database that already has users. */
import { hashPassword } from './auth.ts';
import { config } from './config.ts';
import { openDatabase } from './db.ts';

if (config.isProduction) throw new Error('Refusing to seed demo accounts in production');
const db = openDatabase(config.databasePath);
if (db.prepare('SELECT 1 FROM users').get()) {
  console.log('Database already has data; delete server/data to reseed.');
  process.exit(0);
}
const password = 'demo-password-1';
const hash = await hashPassword(password);
const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

db.transaction(() => {
  const user = db.prepare('INSERT INTO users (name,email,password_hash) VALUES (?,?,?)');
  const [asha, ravi, meera] = ['Asha', 'Ravi', 'Meera'].map((n) =>
    Number(user.run(n, `${n.toLowerCase()}@example.com`, hash).lastInsertRowid));
  const project = Number(db.prepare('INSERT INTO projects (name,description) VALUES (?,?)')
    .run('Customer Portal', 'Self-service portal for customers').lastInsertRowid);
  const member = db.prepare('INSERT INTO project_members (project_id,user_id,role) VALUES (?,?,?)');
  member.run(project, asha, 'owner');
  member.run(project, ravi, 'member');
  member.run(project, meera, 'member');

  const story = db.prepare(
    'INSERT INTO user_stories (project_id,title,status,priority,story_points,position) VALUES (?,?,?,?,?,?)');
  const task = db.prepare(
    'INSERT INTO tasks (story_id,title,status,priority,assignee_id,due_date,position) VALUES (?,?,?,?,?,?,?)');
  const data = [
    ['As a customer, I can sign in', 'in_progress', 'high', 5, [
      ['Design login screen', 'done', 'medium', meera, day(-3)],
      ['Build session API', 'in_progress', 'high', asha, day(1)],
      ['Add rate limiting', 'todo', 'medium', ravi, day(-1)]]],
    ['As a customer, I can view my invoices', 'todo', 'medium', 8, [
      ['Invoice list endpoint', 'todo', 'medium', ravi, day(4)],
      ['Invoice table UI', 'blocked', 'low', meera, null]]],
    ['As a customer, I can raise a support ticket', 'backlog', 'low', 3, []],
  ] as const;
  data.forEach(([title, status, priority, points, tasks], i) => {
    const sid = Number(story.run(project, title, status, priority, points, i).lastInsertRowid);
    tasks.forEach((t, j) => task.run(sid, t[0], t[1], t[2], t[3], t[4], j));
  });
})();
console.log(`Seeded. Sign in as asha@example.com / ${password} (also ravi@ and meera@).`);
