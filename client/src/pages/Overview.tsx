/** At-a-glance project health, Sprint & Burndown, and Project Activity History. */
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  api, apiPaged, label, TASK_STATUSES,
  type ActivityItem, type SprintCompleteResult, type Story, type Tree,
} from '../api.ts';
import { useLiveEvent } from '../hooks.ts';
import type { ViewProps } from './Backlog.tsx';

export function Overview({ tree }: { tree: Tree }) {
  const { tasks, open, done, overdue, upcoming, percent, statusCounts, now } = useMemo(() => {
    const allTasks = tree.stories.flatMap((s) => s.tasks);
    const today = new Date().toISOString().slice(0, 10);
    const openList = allTasks.filter((t) => t.status !== 'done');
    const doneCount = allTasks.length - openList.length;
    const overdueList = openList.filter((t) => t.dueDate && t.dueDate < today);
    const upcomingList = openList.filter((t) => t.dueDate && t.dueDate >= today)
      .sort((a, b) => a.dueDate!.localeCompare(b.dueDate!)).slice(0, 5);
    const counts: Record<string, number> = { todo: 0, in_progress: 0, blocked: 0, done: 0 };
    for (const t of allTasks) counts[t.status] = (counts[t.status] ?? 0) + 1;
    return {
      tasks: allTasks,
      open: openList,
      done: doneCount,
      overdue: overdueList,
      upcoming: upcomingList,
      percent: allTasks.length ? Math.round((doneCount / allTasks.length) * 100) : 0,
      statusCounts: counts,
      now: today,
    };
  }, [tree.stories]);

  return (
    <>
      <div className="tiles">
        <div className="card"><b>{percent}%</b>complete</div>
        <div className="card"><b>{tree.stories.length}</b>user stories</div>
        <div className="card"><b>{open.length}</b>open tasks</div>
        <div className="card"><b>{overdue.length}</b>overdue</div>
      </div>
      <div className="columns">
        <section className="card">
          <h2>Tasks by status</h2>
          {TASK_STATUSES.map((status) => {
            const n = statusCounts[status] ?? 0;
            return (
              <div key={status} className="bar">
                <span>{label(status)}</span><progress value={n} max={tasks.length || 1} /><span>{n}</span>
              </div>
            );
          })}
        </section>
        <section className="card">
          <h2>Needs attention</h2>
          {overdue.length + upcoming.length === 0 && <p className="muted">No dated tasks are open.</p>}
          <ul className="list">
            {[...overdue, ...upcoming].map((t) => (
              <li key={t.id}>
                <span className={`badge ${t.dueDate! < now ? 'failed' : ''}`}>{t.dueDate! < now ? 'Overdue' : 'Due'}</span>
                {t.title}<span className="spacer" /><small className="muted">{t.dueDate}</small>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </>
  );
}

/** Sprint planning + Burndown chart derived from active sprint stories and tasks. */
export function Sprint({ tree, run }: Pick<ViewProps, 'tree' | 'run'>) {
  const [sprintDays, setSprintDays] = useState(14);
  const [completeResult, setCompleteResult] = useState<SprintCompleteResult | null>(null);
  const [moveUnfinished, setMoveUnfinished] = useState(true);

  const { sprintStories, backlogStories, totalPoints, donePoints, totalTasks, doneTasks, burndown } = useMemo(() => {
    const active = tree.stories.filter((s) => s.status !== 'backlog');
    const backlog = tree.stories.filter((s) => s.status === 'backlog');
    const ptsTotal = active.reduce((sum, s) => sum + (s.storyPoints ?? 0), 0);
    const ptsDone = active.filter((s) => s.status === 'done').reduce((sum, s) => sum + (s.storyPoints ?? 0), 0);
    const sprintTasks = active.flatMap((s) => s.tasks);
    const tasksDone = sprintTasks.filter((t) => t.status === 'done').length;

    const usePoints = ptsTotal > 0;
    const totalScope = usePoints ? ptsTotal : sprintTasks.length;

    // Build day buckets across the sprint window ending today.
    const todayMs = Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate());
    const startMs = todayMs - (sprintDays - 1) * 86_400_000;

    // Determine completion date for done items (story updatedAt or task updatedAt).
    const completedItems: { day: string; weight: number }[] = [];
    if (usePoints) {
      for (const s of active) {
        if (s.status === 'done' && (s.storyPoints ?? 0) > 0) {
          completedItems.push({ day: (s.updatedAt ?? '').slice(0, 10), weight: s.storyPoints ?? 0 });
        }
      }
    } else {
      for (const t of sprintTasks) {
        if (t.status === 'done') {
          completedItems.push({ day: (t.updatedAt ?? '').slice(0, 10), weight: 1 });
        }
      }
    }

    const points: { dayLabel: string; ideal: number; actual: number }[] = [];
    for (let i = 0; i < sprintDays; i++) {
      const iso = new Date(startMs + i * 86_400_000).toISOString().slice(0, 10);
      const completedByDay = completedItems.reduce((acc, item) => (item.day && item.day <= iso ? acc + item.weight : acc), 0);
      const ideal = Math.max(0, totalScope - (totalScope * i) / Math.max(1, sprintDays - 1));
      const actual = Math.max(0, totalScope - completedByDay);
      points.push({ dayLabel: iso.slice(5), ideal, actual });
    }

    return {
      sprintStories: active,
      backlogStories: backlog,
      totalPoints: ptsTotal,
      donePoints: ptsDone,
      totalTasks: sprintTasks.length,
      doneTasks: tasksDone,
      burndown: { usePoints, totalScope, points },
    };
  }, [tree.stories, sprintDays]);

  const moveStory = (s: Story, status: string) =>
    run(() => api('PATCH', `/stories/${s.id}`, { version: s.version, status }));

  const completeSprint = () =>
    run(async () => {
      const res = await api<SprintCompleteResult>('POST', `/projects/${tree.id}/sprint/complete`, {
        action: moveUnfinished ? 'move_unfinished_to_backlog' : 'keep_unfinished',
        generateReport: true,
      });
      setCompleteResult(res);
    });

  // SVG chart coordinates
  const width = 640;
  const height = 220;
  const padL = 40;
  const padR = 16;
  const padT = 16;
  const padB = 28;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;
  const maxY = Math.max(1, burndown.totalScope);
  const xAt = (i: number) => padL + (i / Math.max(1, burndown.points.length - 1)) * plotW;
  const yAt = (val: number) => padT + (1 - val / maxY) * plotH;
  const idealPath = burndown.points.map((p, i) => `${i === 0 ? 'M' : 'L'}${xAt(i).toFixed(1)},${yAt(p.ideal).toFixed(1)}`).join(' ');
  const actualPath = burndown.points.map((p, i) => `${i === 0 ? 'M' : 'L'}${xAt(i).toFixed(1)},${yAt(p.actual).toFixed(1)}`).join(' ');

  return (
    <>
      <div className="tiles">
        <div className="card"><b>{sprintStories.length}</b>in sprint</div>
        <div className="card"><b>{donePoints}/{totalPoints}</b>story points done</div>
        <div className="card"><b>{doneTasks}/{totalTasks}</b>sprint tasks done</div>
        <div className="card"><b>{backlogStories.length}</b>in backlog</div>
      </div>

      <section className="card" style={{ marginTop: 12 }}>
        <div className="row">
          <h2>Sprint burndown ({burndown.usePoints ? 'story points' : 'tasks'})</h2>
          <span className="spacer" />
          <label className="inline-label">
            Window
            <select value={sprintDays} onChange={(e) => setSprintDays(Number(e.target.value))}>
              <option value={7}>7 days</option>
              <option value={14}>14 days</option>
              <option value={21}>21 days</option>
            </select>
          </label>
        </div>
        {burndown.totalScope === 0 ? (
          <p className="muted">Add stories to the active sprint to track burndown progress.</p>
        ) : (
          <div className="chart-wrap">
            <svg viewBox={`0 0 ${width} ${height}`} className="burndown-svg" role="img" aria-label="Sprint burndown chart">
              <line x1={padL} y1={padT} x2={padL} y2={height - padB} stroke="var(--line)" />
              <line x1={padL} y1={height - padB} x2={width - padR} y2={height - padB} stroke="var(--line)" />
              <text x={padL - 6} y={padT + 8} textAnchor="end" fontSize="11" fill="var(--muted)">{maxY}</text>
              <text x={padL - 6} y={height - padB} textAnchor="end" fontSize="11" fill="var(--muted)">0</text>
              <path d={idealPath} fill="none" stroke="var(--muted)" strokeWidth="2" strokeDasharray="5 5" />
              <path d={actualPath} fill="none" stroke="var(--accent)" strokeWidth="2.5" />
              {burndown.points.map((p, i) => (
                (i === 0 || i === burndown.points.length - 1 || i % Math.max(1, Math.floor(burndown.points.length / 5)) === 0) && (
                  <text key={p.dayLabel} x={xAt(i)} y={height - 8} textAnchor="middle" fontSize="10" fill="var(--muted)">{p.dayLabel}</text>
                )
              ))}
            </svg>
            <div className="row muted" style={{ fontSize: '.85rem' }}>
              <span><span className="legend-dot ideal" /> Ideal pace</span>
              <span><span className="legend-dot actual" /> Remaining {burndown.usePoints ? 'points' : 'tasks'}</span>
            </div>
          </div>
        )}
      </section>

      <section className="card">
        <div className="row">
          <h2>Complete sprint</h2>
          <span className="spacer" />
          <label className="chip-toggle">
            <input type="checkbox" checked={moveUnfinished} onChange={(e) => setMoveUnfinished(e.target.checked)} />
            Move unfinished stories back to backlog
          </label>
          <button onClick={() => void completeSprint()} disabled={sprintStories.length === 0}>Complete sprint</button>
        </div>
        {completeResult && (
          <p className="muted" style={{ marginTop: 8 }}>
            Sprint completed: {completeResult.completedStories} stories ({completeResult.completedPoints} pts) done,
            {' '}{completeResult.movedToBacklog} moved to backlog
            {completeResult.reportId ? ` · Report #${completeResult.reportId} queued in Reports.` : '.'}
          </p>
        )}
      </section>

      <div className="columns">
        <section className="card">
          <h2>Active sprint ({sprintStories.length})</h2>
          {sprintStories.length === 0 && <p className="muted">No stories in the current sprint.</p>}
          <ul className="list">
            {sprintStories.map((s) => (
              <li key={s.id}>
                <span className={`badge ${s.status}`}>{label(s.status)}</span>
                <span>{s.title}</span>
                {s.storyPoints != null && <span className="badge">{s.storyPoints} pts</span>}
                <span className="spacer" />
                <button className="ghost small-btn" onClick={() => void moveStory(s, 'backlog')}>→ Backlog</button>
              </li>
            ))}
          </ul>
        </section>
        <section className="card">
          <h2>Backlog candidates ({backlogStories.length})</h2>
          {backlogStories.length === 0 && <p className="muted">Backlog is empty.</p>}
          <ul className="list">
            {backlogStories.map((s) => (
              <li key={s.id}>
                <span className={`badge p-${s.priority}`}>{label(s.priority)}</span>
                <span>{s.title}</span>
                {s.storyPoints != null && <span className="badge">{s.storyPoints} pts</span>}
                <span className="spacer" />
                <button className="ghost small-btn" onClick={() => void moveStory(s, 'todo')}>+ Sprint</button>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </>
  );
}

/** Paginated project activity timeline derived from stories, tasks, comments, and reports. */
export function Activity({ projectId }: { projectId: number }) {
  const [kind, setKind] = useState<'all' | 'story' | 'task' | 'comment' | 'report'>('all');
  const [limit, setLimit] = useState(25);
  const [items, setItems] = useState<ActivityItem[]>([]);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const res = await apiPaged<ActivityItem[]>(`/projects/${projectId}/activity?kind=${kind}&limit=${limit}&offset=0`);
      setItems(res.items);
      setTotal(res.total ?? res.items.length);
      setError('');
    } catch (e) {
      setError((e as Error).message);
    }
  }, [projectId, kind, limit]);

  useEffect(() => {
    void load();
  }, [load]);

  useLiveEvent((event) => {
    if ((event.type === 'project.updated' || event.type === 'report.updated') && event.projectId === projectId) {
      void load();
    }
  });

  return (
    <>
      <div className="row" style={{ marginBottom: 12 }}>
        <div className="segmented" role="group" aria-label="Activity filter">
          {(['all', 'story', 'task', 'comment', 'report'] as const).map((k) => (
            <button key={k} type="button" className={kind === k ? '' : 'ghost'} onClick={() => { setKind(k); setLimit(25); }}>
              {k === 'all' ? 'All' : label(k)}
            </button>
          ))}
        </div>
        <span className="spacer" />
        <small className="muted">{total} events</small>
      </div>
      {error && <p className="error">{error}</p>}
      <section className="card">
        {items.length === 0 && <p className="muted">No activity recorded yet.</p>}
        <ul className="list">
          {items.map((a) => (
            <li key={`${a.kind}:${a.id}:${a.ts}`}>
              <span className="badge">{label(a.kind)}</span>
              <strong>{a.title}</strong>
              <span className="muted">{a.detail}</span>
              <span className="spacer" />
              <small className="muted">{a.actor ? `${a.actor} · ` : ''}{new Date(a.ts).toLocaleString()}</small>
            </li>
          ))}
        </ul>
        {items.length < total && (
          <button className="ghost" onClick={() => setLimit((l) => l + 25)}>
            Load more ({total - items.length} remaining)
          </button>
        )}
      </section>
    </>
  );
}
