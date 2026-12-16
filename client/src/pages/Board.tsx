/** Tasks by status. Drag a card, or use its status menu (keyboard and touch friendly). */
import { useEffect, useMemo, useState } from 'react';
import { api, label, TASK_STATUSES, type Task } from '../api.ts';
import { Options, TaskEditor } from '../components/Editors.tsx';
import { Filters, matches, noFilter } from '../components/Filters.tsx';
import { useDebouncedValue } from '../hooks.ts';
import type { ViewProps } from './Backlog.tsx';

export function Board({ tree, reload, run, meId, isOwner, initialTaskId }: ViewProps) {
  const [editing, setEditing] = useState<Task>();
  const [filter, setFilter] = useState(noFilter);
  const [optimistic, setOptimistic] = useState<Record<number, string>>({});
  const [dragOver, setDragOver] = useState<string | null>(null);
  const debouncedText = useDebouncedValue(filter.text, 100);
  const effectiveFilter = useMemo(() => ({ ...filter, text: debouncedText }), [filter, debouncedText]);

  const memberMap = useMemo(() => new Map(tree.members.map((m) => [m.id, m.name])), [tree.members]);

  useEffect(() => {
    setOptimistic({});
  }, [tree]);

  const { allTasks, byStatus } = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10);
    const all: Task[] = [];
    const grouped: Record<string, Task[]> = { todo: [], in_progress: [], blocked: [], done: [] };
    for (const s of tree.stories) {
      if (effectiveFilter.sprintOnly && s.status === 'backlog') continue;
      for (const raw of s.tasks) {
        const status = optimistic[raw.id] ?? raw.status;
        const t = status === raw.status ? { ...raw, storyTitle: s.title } : { ...raw, status, storyTitle: s.title };
        all.push(t);
        if (matches(t, effectiveFilter, today)) {
          (grouped[t.status] ??= []).push(t);
        }
      }
    }
    return { allTasks: all, byStatus: grouped };
  }, [tree.stories, effectiveFilter, optimistic]);

  useEffect(() => {
    if (!initialTaskId) return;
    const found = allTasks.find((t) => t.id === initialTaskId);
    if (found) setEditing(found);
  }, [initialTaskId, allTasks]);

  const setStatus = async (t: Task, status: string) => {
    if (t.status === status) return;
    setOptimistic((prev) => ({ ...prev, [t.id]: status }));
    const ok = await run(() => api('PATCH', `/tasks/${t.id}`, { version: t.version, status }));
    if (!ok) {
      setOptimistic((prev) => {
        const next = { ...prev };
        delete next[t.id];
        return next;
      });
    }
  };

  return (
    <>
      <Filters value={filter} onChange={setFilter} members={tree.members} showSprintToggle />
      <div className="board">
        {TASK_STATUSES.map((status) => {
          const columnTasks = byStatus[status] ?? [];
          return (
            <section key={status}
              className={dragOver === status ? 'column drag-over' : 'column'}
              onDragOver={(e) => { e.preventDefault(); if (dragOver !== status) setDragOver(status); }}
              onDragLeave={() => setDragOver((cur) => (cur === status ? null : cur))}
              onDrop={(e) => {
                setDragOver(null);
                const id = Number(e.dataTransfer.getData('text/plain'));
                const task = allTasks.find((t) => t.id === id);
                if (task) void setStatus(task, status);
              }}>
              <h2>{label(status)} <span className="badge">{columnTasks.length}</span></h2>
              {columnTasks.map((t) => (
                <article key={t.id} className="card kanban-card" draggable onDragStart={(e) => e.dataTransfer.setData('text/plain', String(t.id))}>
                  <div className="row">
                    <button className="link card-title" onClick={() => setEditing(t)}>{t.title}</button>
                    <span className={`badge p-${t.priority}`}>{label(t.priority)}</span>
                  </div>
                  <small className="muted">{t.storyTitle}</small>
                  <small className="muted">{(t.assigneeId ? memberMap.get(t.assigneeId) : undefined) ?? 'Unassigned'}{t.dueDate && ` · ${t.dueDate}`}</small>
                  <select aria-label={`Status of ${t.title}`} value={t.status} onChange={(e) => void setStatus(t, e.target.value)}>
                    <Options values={TASK_STATUSES} />
                  </select>
                </article>
              ))}
            </section>
          );
        })}
      </div>
      {editing && <TaskEditor task={editing} stories={tree.stories} members={tree.members} meId={meId} isOwner={isOwner}
        onClose={() => setEditing(undefined)} onSaved={reload} />}
    </>
  );
}
