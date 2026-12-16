/** Zod schemas validate requests and also generate the OpenAPI document. */
import { z } from 'zod';

export const STORY_STATUSES = ['backlog', 'todo', 'in_progress', 'review', 'done'] as const;
export const TASK_STATUSES = ['todo', 'in_progress', 'blocked', 'done'] as const;
export const PRIORITIES = ['low', 'medium', 'high'] as const;

const title = z.string().trim().min(1).max(150);
const description = z.string().trim().max(5000);
const version = z.number().int().positive().describe('Version you last read; a stale value returns 409');
const id = z.number().int().positive();
const position = z.number().int().min(0).describe('Zero-based index within the parent');
const email = z.string().trim().toLowerCase().pipe(z.email().max(254));
const dueDate = z.iso.date().nullable();

export const registerBody = z.strictObject({
  name: z.string().trim().min(1).max(80),
  email,
  password: z.string().min(10).max(128),
  registrationCode: z.string().max(100).optional(),
});
export const loginBody = z.strictObject({ email, password: z.string().min(1).max(128) });

export const projectCreate = z.strictObject({ name: title, description: description.default('') });
export const projectUpdate = z.strictObject({
  version, name: title.optional(), description: description.optional(),
  status: z.enum(['active', 'archived']).optional(),
});
export const memberAdd = z.strictObject({ email });

export const storyCreate = z.strictObject({
  title, description: description.default(''),
  status: z.enum(STORY_STATUSES).default('backlog'),
  priority: z.enum(PRIORITIES).default('medium'),
  storyPoints: z.number().int().min(0).max(100).nullable().default(null),
});
export const storyUpdate = z.strictObject({
  version, title: title.optional(), description: description.optional(),
  status: z.enum(STORY_STATUSES).optional(), priority: z.enum(PRIORITIES).optional(),
  storyPoints: z.number().int().min(0).max(100).nullable().optional(),
});
export const storyMove = z.strictObject({ position });

export const taskCreate = z.strictObject({
  title, description: description.default(''),
  status: z.enum(TASK_STATUSES).default('todo'),
  priority: z.enum(PRIORITIES).default('medium'),
  assigneeId: id.nullable().default(null),
  dueDate: dueDate.default(null),
});
export const taskUpdate = z.strictObject({
  version, title: title.optional(), description: description.optional(),
  status: z.enum(TASK_STATUSES).optional(), priority: z.enum(PRIORITIES).optional(),
  assigneeId: id.nullable().optional(), dueDate: dueDate.optional(),
});
export const taskMove = z.strictObject({ storyId: id, position });
export const myTasksQuery = z.strictObject({
  status: z.enum(TASK_STATUSES).optional(),
  priority: z.enum(PRIORITIES).optional(),
  projectId: z.coerce.number().int().positive().optional(),
  q: z.string().trim().max(100).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  offset: z.coerce.number().int().min(0).optional(),
});
export const paginationQuery = z.strictObject({
  limit: z.coerce.number().int().min(1).max(100).optional(),
  offset: z.coerce.number().int().min(0).optional(),
});
export const activityQuery = z.strictObject({
  limit: z.coerce.number().int().min(1).max(100).optional(),
  offset: z.coerce.number().int().min(0).optional(),
  kind: z.enum(['all', 'story', 'task', 'comment', 'report']).optional(),
});
export const searchQuery = z.strictObject({
  q: z.string().trim().min(1).max(100),
  projectId: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().min(1).max(50).optional(),
});
export const sprintCompleteBody = z.strictObject({
  action: z.enum(['move_unfinished_to_backlog', 'keep_unfinished']).default('move_unfinished_to_backlog'),
  generateReport: z.boolean().default(true),
});

// Response shapes (documentation only).
const ts = z.string().describe('ISO-8601 UTC timestamp');
export const User = z.object({ id, name: z.string(), email: z.string() });
export const Project = z.object({
  id, name: z.string(), description: z.string(), status: z.enum(['active', 'archived']),
  version: id, createdAt: ts, updatedAt: ts, role: z.enum(['owner', 'member']),
});
export const Task = z.object({
  id, storyId: id, title: z.string(), description: z.string(), status: z.enum(TASK_STATUSES),
  priority: z.enum(PRIORITIES), assigneeId: id.nullable(), dueDate: z.string().nullable(),
  position, version: id, createdAt: ts, updatedAt: ts,
});
export const Story = z.object({
  id, projectId: id, title: z.string(), description: z.string(), status: z.enum(STORY_STATUSES),
  priority: z.enum(PRIORITIES), storyPoints: z.number().int().nullable(),
  position, version: id, createdAt: ts, updatedAt: ts,
});
export const StoryWithTasks = Story.extend({ tasks: z.array(Task) });
export const Hierarchy = Project.extend({ members: z.array(User.extend({ role: z.enum(['owner', 'member']) })), stories: z.array(StoryWithTasks) });
export const ProjectDetail = Project.extend({ members: z.array(User.extend({ role: z.enum(['owner', 'member']) })) });
export const Notification = z.object({ id, projectId: id, message: z.string(), readAt: ts.nullable(), createdAt: ts });
export const Report = z.object({
  id, projectId: id, status: z.enum(['queued', 'ready', 'failed']), attempts: z.number().int(),
  result: z.record(z.string(), z.unknown()).nullable(), error: z.string().nullable(),
  createdAt: ts, completedAt: ts.nullable(),
});

export const commentCreate = z.strictObject({ body: z.string().trim().min(1).max(2000) });
export const commentUpdate = z.strictObject({ body: z.string().trim().min(1).max(2000) });
export const Comment = z.object({ id, taskId: id, userId: id, author: z.string(), body: z.string(), createdAt: ts });

export const ActivityItem = z.object({
  kind: z.enum(['story', 'task', 'comment', 'report']),
  id,
  title: z.string(),
  detail: z.string(),
  actor: z.string().nullable(),
  ts,
});
export const SearchResults = z.object({
  projects: z.array(z.object({ id, name: z.string(), description: z.string(), status: z.enum(['active', 'archived']) })),
  stories: z.array(z.object({ id, projectId: id, projectName: z.string(), title: z.string(), status: z.enum(STORY_STATUSES), priority: z.enum(PRIORITIES) })),
  tasks: z.array(z.object({ id, storyId: id, projectId: id, projectName: z.string(), storyTitle: z.string(), title: z.string(), status: z.enum(TASK_STATUSES), priority: z.enum(PRIORITIES), dueDate: z.string().nullable() })),
});
export const SprintCompleteResult = z.object({
  completedStories: z.number().int(),
  completedPoints: z.number().int(),
  movedToBacklog: z.number().int(),
  reportId: id.nullable(),
});
