export type Role = 'owner' | 'member';
export interface User { id: number; name: string; email: string }
export interface Member extends User { role: Role }
export interface Project {
  id: number; name: string; description: string; status: 'active' | 'archived';
  version: number; role: Role; taskCount?: number; doneCount?: number;
  createdAt?: string; updatedAt?: string;
}
export interface Task {
  id: number; storyId: number; title: string; description: string; status: string; priority: string;
  assigneeId: number | null; dueDate: string | null; position: number; version: number;
  createdAt?: string; updatedAt?: string;
  projectId?: number; projectName?: string; storyTitle?: string;
}
export interface Story {
  id: number; projectId: number; title: string; description: string; status: string; priority: string;
  storyPoints: number | null; position: number; version: number; tasks: Task[];
  createdAt?: string; updatedAt?: string;
}
export interface Tree extends Project { members: Member[]; stories: Story[] }
export interface Note { id: number; projectId: number; message: string; readAt: string | null; createdAt: string }
export interface NotificationsResponse { unread: number; total?: number; items: Note[] }
export interface Report {
  id: number; status: 'queued' | 'ready' | 'failed'; attempts: number; error: string | null; createdAt: string;
  result: null | {
    stories: { total: number; totalPoints: number; donePoints: number };
    tasks: {
      total: number; completionPercent: number; unassigned: number;
      byStatus: Record<string, number>; overdue: { id: number; title: string; dueDate: string }[];
    };
    workload: { name: string; open: number; done: number }[];
  };
}
export interface Comment { id: number; taskId?: number; userId: number; author: string; body: string; createdAt: string }
export interface ActivityItem {
  kind: 'story' | 'task' | 'comment' | 'report';
  id: number; title: string; detail: string; actor: string | null; ts: string;
}
export interface SearchResults {
  projects: { id: number; name: string; description: string; status: 'active' | 'archived' }[];
  stories: { id: number; projectId: number; projectName: string; title: string; status: string; priority: string }[];
  tasks: { id: number; storyId: number; projectId: number; projectName: string; storyTitle: string; title: string; status: string; priority: string; dueDate: string | null }[];
}
export interface SprintCompleteResult {
  completedStories: number; completedPoints: number; movedToBacklog: number; reportId: number | null;
}

export const STORY_STATUSES = ['backlog', 'todo', 'in_progress', 'review', 'done'];
export const TASK_STATUSES = ['todo', 'in_progress', 'blocked', 'done'];
export const PRIORITIES = ['low', 'medium', 'high'];
export const label = (v: string) => (v === 'todo' ? 'To do' : v.replace('_', ' ').replace(/^\w/, (c) => c.toUpperCase()));

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<{ data: T; total: number | null }> {
  const res = await fetch(`/api${path}`, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const totalHeader = res.headers.get('X-Total-Count');
  const total = totalHeader !== null ? Number(totalHeader) : null;
  if (res.status === 204) return { data: undefined as T, total };
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    if (res.status === 401 && !path.startsWith('/auth/')) window.dispatchEvent(new Event('signed-out'));
    const details = data?.error?.details?.map((d: any) => `${d.field}: ${d.message}`).join(', ');
    throw new ApiError(res.status, details || data?.error?.message || `Request failed (${res.status})`);
  }
  return { data: data as T, total };
}

export async function api<T = void>(method: string, path: string, body?: unknown): Promise<T> {
  return (await request<T>(method, path, body)).data;
}

export async function apiPaged<T>(path: string): Promise<{ items: T; total: number | null }> {
  const { data, total } = await request<T>('GET', path);
  return { items: data, total };
}
