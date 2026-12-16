import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, apiPaged, label, PRIORITIES, TASK_STATUSES, type Project, type Task } from '../api.ts';
import { Options } from '../components/Editors.tsx';
import { useDebouncedValue, useLiveEvent, useResource } from '../hooks.ts';

export function MyWorkPage() {
  const [status, setStatus] = useState('');
  const [priority, setPriority] = useState('');
  const [projectId, setProjectId] = useState('');
  const [search, setSearch] = useState('');
  const [limit, setLimit] = useState(50);
  const debouncedQ = useDebouncedValue(search, 180);

  const [tasks, setTasks] = useState<Task[]>();
  const [total, setTotal] = useState(0);
  const [error, setError] = useState('');
  const { data: projects } = useResource<Project[]>('/projects');

  const query = useMemo(() => {
    const p = new URLSearchParams();
    if (status) p.set('status', status);
    if (priority) p.set('priority', priority);
    if (projectId) p.set('projectId', projectId);
    if (debouncedQ.trim()) p.set('q', debouncedQ.trim());
    p.set('limit', String(limit));
    p.set('offset', '0');
    return p.toString();
  }, [status, priority, projectId, debouncedQ, limit]);

  const load = useCallback(async () => {
    try {
      const res = await apiPaged<Task[]>(`/me/tasks?${query}`);
      setTasks(res.items);
      setTotal(res.total ?? res.items.length);
      setError('');
    } catch (e) {
      setError((e as Error).message);
    }
  }, [query]);

  useEffect(() => {
    void load();
  }, [load]);

  useLiveEvent((event) => {
    if (event.type === 'project.updated') void load();
  });

  const stats = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10);
    const list = tasks ?? [];
    const open = list.filter((t) => t.status !== 'done');
    const overdue = open.filter((t) => t.dueDate && t.dueDate < today);
    const blocked = open.filter((t) => t.status === 'blocked');
    return { open: open.length, overdue: overdue.length, blocked: blocked.length, done: list.length - open.length };
  }, [tasks]);

  const updateStatus = async (task: Task, nextStatus: string) => {
    if (task.status === nextStatus) return;
    setTasks((prev) => prev?.map((t) => (t.id === task.id ? { ...t, status: nextStatus } : t)));
    try {
      const updated = await api<Task>('PATCH', `/tasks/${task.id}`, { version: task.version, status: nextStatus });
      setTasks((prev) => prev?.map((t) => (t.id === task.id ? { ...t, ...updated } : t)));
      setError('');
    } catch (e) {
      setError((e as Error).message);
      void load();
    }
  };

  return (
    <>
      <h1>My work</h1>
      <div className="tiles" style={{ marginBottom: 12 }}>
        <div className="card"><b>{stats.open}</b>open</div>
        <div className="card"><b>{stats.overdue}</b>overdue</div>
        <div className="card"><b>{stats.blocked}</b>blocked</div>
        <div className="card"><b>{stats.done}</b>done</div>
      </div>

      <div className="filters">
        <input type="search" placeholder="Search my tasks" aria-label="Search my tasks" value={search}
          onChange={(e) => setSearch(e.target.value)} />
        <select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">All statuses</option>
          <Options values={TASK_STATUSES} />
        </select>
        <select aria-label="Priority" value={priority} onChange={(e) => setPriority(e.target.value)}>
          <option value="">Any priority</option>
          <Options values={PRIORITIES} />
        </select>
        <select aria-label="Project" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
          <option value="">All projects</option>
          {projects?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </div>

      {error && <p className="error">{error}</p>}
      {tasks?.length === 0 && <p className="muted">No tasks match your filters.</p>}
      <ul className="list card">
        {tasks?.map((t) => (
          <li key={t.id}>
            <span className={`badge ${t.status}`}>{label(t.status)}</span>
            <span className={`badge p-${t.priority}`}>{label(t.priority)}</span>
            <Link to={`/projects/${t.projectId}?tab=Board&task=${t.id}`}>{t.title}</Link>
            <span className="muted">{t.projectName} › {t.storyTitle}</span>
            <span className="spacer" />
            {t.dueDate && <small className="muted">Due {t.dueDate}</small>}
            <select aria-label={`Status of ${t.title}`} className="compact-select" value={t.status}
              onChange={(e) => void updateStatus(t, e.target.value)}>
              <Options values={TASK_STATUSES} />
            </select>
          </li>
        ))}
      </ul>
      {tasks && tasks.length < total && (
        <button className="ghost" onClick={() => setLimit((l) => l + 50)}>
          Load more ({total - tasks.length} remaining)
        </button>
      )}
    </>
  );
}
