/** The hierarchy view: user stories with their tasks nested underneath. */
import { useEffect, useMemo, useState } from 'react';
import { api, label, type Story, type Task, type Tree } from '../api.ts';
import { StoryEditor, TaskEditor } from '../components/Editors.tsx';
import { Filters, isFiltering, matches, noFilter } from '../components/Filters.tsx';
import { QuickAdd } from '../components/QuickAdd.tsx';
import { useDebouncedValue } from '../hooks.ts';

export interface ViewProps {
  tree: Tree;
  reload: () => unknown;
  run: (fn: () => Promise<unknown>) => Promise<boolean>;
  meId?: number;
  isOwner?: boolean;
  initialTaskId?: number;
}

export function Backlog({ tree, reload, run, meId, isOwner, initialTaskId }: ViewProps) {
  const [collapsed, setCollapsed] = useState<Set<number>>(new Set());
  const [story, setStory] = useState<Story>();
  const [task, setTask] = useState<Task>();
  const [filter, setFilter] = useState(noFilter);
  const [scope, setScope] = useState<'all' | 'sprint' | 'backlog'>('all');
  const debouncedText = useDebouncedValue(filter.text, 100);
  const effectiveFilter = useMemo(() => ({ ...filter, text: debouncedText }), [filter, debouncedText]);
  const filtering = isFiltering(effectiveFilter);

  useEffect(() => {
    if (!initialTaskId) return;
    for (const s of tree.stories) {
      const found = s.tasks.find((t) => t.id === initialTaskId);
      if (found) { setTask(found); break; }
    }
  }, [initialTaskId, tree.stories]);

  const memberMap = useMemo(() => new Map(tree.members.map((m) => [m.id, m.name])), [tree.members]);
  const name = (id: number | null) => (id ? memberMap.get(id) ?? 'Unassigned' : 'Unassigned');

  const toggle = (id: number) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  };

  const visibleStories = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10);
    return tree.stories
      .filter((s) => {
        if (scope === 'sprint') return s.status !== 'backlog';
        if (scope === 'backlog') return s.status === 'backlog';
        return true;
      })
      .map((s) => {
        const shown = s.tasks.filter((t) => matches(t, effectiveFilter, today));
        return { story: s, shown, done: s.tasks.filter((t) => t.status === 'done').length };
      })
      .filter(({ shown }) => !filtering || shown.length > 0);
  }, [tree.stories, scope, effectiveFilter, filtering]);

  const moveStory = (s: Story, position: number) => run(() => api('POST', `/stories/${s.id}/move`, { position }));
  const moveTask = (t: Task, position: number) =>
    run(() => api('POST', `/tasks/${t.id}/move`, { storyId: t.storyId, position }));
  const toggleSprint = (s: Story) => {
    const nextStatus = s.status === 'backlog' ? 'todo' : 'backlog';
    return run(() => api('PATCH', `/stories/${s.id}`, { version: s.version, status: nextStatus }));
  };

  return (
    <>
      <div className="row" style={{ marginBottom: 10 }}>
        <div className="segmented" role="group" aria-label="Story scope">
          <button type="button" className={scope === 'all' ? '' : 'ghost'} onClick={() => setScope('all')}>All ({tree.stories.length})</button>
          <button type="button" className={scope === 'sprint' ? '' : 'ghost'} onClick={() => setScope('sprint')}>
            Active sprint ({tree.stories.filter((s) => s.status !== 'backlog').length})
          </button>
          <button type="button" className={scope === 'backlog' ? '' : 'ghost'} onClick={() => setScope('backlog')}>
            Backlog ({tree.stories.filter((s) => s.status === 'backlog').length})
          </button>
        </div>
      </div>
      <Filters value={filter} onChange={setFilter} members={tree.members} />
      {tree.stories.length === 0 && <p className="muted">No user stories yet. Add the first one below.</p>}
      {visibleStories.map(({ story: s, shown, done }, i) => {
        const open = !collapsed.has(s.id);
        return (
          <section key={s.id} className="card story">
            <div className="row">
              <button className="icon" aria-expanded={open} aria-label="Show tasks" onClick={() => toggle(s.id)}>{open ? '▾' : '▸'}</button>
              <button className="link title" onClick={() => setStory(s)}>{s.title}</button>
              <span className={`badge ${s.status}`}>{label(s.status)}</span>
              <span className={`badge p-${s.priority}`}>{label(s.priority)}</span>
              {s.storyPoints != null && <span className="badge">{s.storyPoints} pts</span>}
              <span className="spacer" />
              <small className="muted">{done}/{s.tasks.length} tasks</small>
              <button className="ghost small-btn" onClick={() => void toggleSprint(s)}>
                {s.status === 'backlog' ? '+ Sprint' : '→ Backlog'}
              </button>
              <button className="icon" aria-label="Move story up" disabled={filtering || scope !== 'all' || i === 0} onClick={() => moveStory(s, i - 1)}>↑</button>
              <button className="icon" aria-label="Move story down" disabled={filtering || scope !== 'all' || i === tree.stories.length - 1} onClick={() => moveStory(s, i + 1)}>↓</button>
            </div>
            {open && (
              <div className="tasks">
                <ul className="list">
                  {shown.map((t, j) => (
                    <li key={t.id}>
                      <span className={`badge ${t.status}`}>{label(t.status)}</span>
                      <button className="link" onClick={() => setTask(t)}>{t.title}</button>
                      <span className="spacer" />
                      <small className="muted">{name(t.assigneeId)}{t.dueDate && ` · due ${t.dueDate}`}</small>
                      <button className="icon" aria-label="Move task up" disabled={filtering || j === 0} onClick={() => moveTask(t, j - 1)}>↑</button>
                      <button className="icon" aria-label="Move task down" disabled={filtering || j === s.tasks.length - 1} onClick={() => moveTask(t, j + 1)}>↓</button>
                    </li>
                  ))}
                </ul>
                <QuickAdd placeholder="Add a task" onAdd={(title) => run(() => api('POST', `/stories/${s.id}/tasks`, { title }))} />
              </div>
            )}
          </section>
        );
      })}
      {filtering && visibleStories.length === 0 && <p className="muted">No tasks match.</p>}
      <QuickAdd placeholder="Add a user story"
        onAdd={(title) => run(() => api('POST', `/projects/${tree.id}/stories`, { title, status: scope === 'sprint' ? 'todo' : 'backlog' }))} />
      {story && <StoryEditor story={story} onClose={() => setStory(undefined)} onSaved={reload} />}
      {task && <TaskEditor task={task} stories={tree.stories} members={tree.members} meId={meId} isOwner={isOwner}
        onClose={() => setTask(undefined)} onSaved={reload} />}
    </>
  );
}
