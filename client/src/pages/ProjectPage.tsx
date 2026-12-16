import { lazy, Suspense, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, type Tree, type User } from '../api.ts';
import { Dialog } from '../components/Dialog.tsx';
import { Options } from '../components/Editors.tsx';
import { useAction, useLiveEvent, useResource } from '../hooks.ts';

const Overview = lazy(() => import('./Overview.tsx').then((m) => ({ default: m.Overview })));
const Sprint = lazy(() => import('./Overview.tsx').then((m) => ({ default: m.Sprint })));
const Activity = lazy(() => import('./Overview.tsx').then((m) => ({ default: m.Activity })));
const Backlog = lazy(() => import('./Backlog.tsx').then((m) => ({ default: m.Backlog })));
const Board = lazy(() => import('./Board.tsx').then((m) => ({ default: m.Board })));
const Reports = lazy(() => import('./Reports.tsx').then((m) => ({ default: m.Reports })));
const Team = lazy(() => import('./Team.tsx').then((m) => ({ default: m.Team })));

const TABS = ['Overview', 'Sprint', 'Backlog', 'Board', 'Reports', 'Activity', 'Team'] as const;
type Tab = (typeof TABS)[number];

export function ProjectPage({ me }: { me: User }) {
  const { projectId } = useParams();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const rawTab = searchParams.get('tab');
  const tab: Tab = TABS.includes(rawTab as Tab) ? (rawTab as Tab) : 'Overview';
  const taskParam = Number(searchParams.get('task'));
  const initialTaskId = Number.isSafeInteger(taskParam) && taskParam > 0 ? taskParam : undefined;

  const { data: tree, error, reload } = useResource<Tree>(`/projects/${projectId}/hierarchy`, 60_000);
  const action = useAction(reload);
  const [editing, setEditing] = useState(false);

  useLiveEvent((event) => {
    if ((event.type === 'project.updated' || event.type === 'report.updated') && String(event.projectId) === projectId) {
      void reload();
    }
  });

  const setTab = (next: Tab) => {
    action.clearError();
    const nextParams = new URLSearchParams(searchParams);
    nextParams.set('tab', next);
    nextParams.delete('task');
    setSearchParams(nextParams, { replace: true });
  };

  if (!tree) return <p className={error ? 'error' : 'muted'}>{error || 'Loading…'}</p>;
  const owner = tree.role === 'owner';
  return (
    <>
      <div className="row">
        <div>
          <h1>{tree.name}</h1>
          <p className="muted">{tree.description}</p>
        </div>
        <span className="spacer" />
        {owner && <button className="ghost" onClick={() => { action.clearError(); setEditing(true); }}>Project settings</button>}
      </div>
      <div className="tabs" role="tablist">
        {TABS.map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)}>{t}</button>
        ))}
      </div>
      {action.error && !editing && <p className="error" role="alert">{action.error}</p>}
      <Suspense fallback={<p className="muted">Loading view…</p>}>
        {tab === 'Overview' && <Overview tree={tree} />}
        {tab === 'Sprint' && <Sprint tree={tree} run={action.run} />}
        {tab === 'Backlog' && <Backlog tree={tree} reload={reload} run={action.run} meId={me.id} isOwner={owner} initialTaskId={initialTaskId} />}
        {tab === 'Board' && <Board tree={tree} reload={reload} run={action.run} meId={me.id} isOwner={owner} initialTaskId={initialTaskId} />}
        {tab === 'Reports' && <Reports projectId={tree.id} />}
        {tab === 'Activity' && <Activity projectId={tree.id} />}
        {tab === 'Team' && <Team tree={tree} me={me} run={action.run} />}
      </Suspense>
      {editing && (
        <Dialog title="Project settings" error={action.error} onClose={() => setEditing(false)}
          onSubmit={async (f) => {
            if (await action.run(() => api('PATCH', `/projects/${tree.id}`, { ...f, version: tree.version }))) setEditing(false);
          }}
          onDelete={() => {
            if (confirm('Delete this project and everything in it?')) {
              void api('DELETE', `/projects/${tree.id}`).then(() => navigate('/'));
            }
          }}>
          <label>Name<input name="name" defaultValue={tree.name} required maxLength={150} /></label>
          <label>Description<textarea name="description" rows={3} defaultValue={tree.description} maxLength={5000} /></label>
          <label>Status<select name="status" defaultValue={tree.status}><Options values={['active', 'archived']} /></select></label>
        </Dialog>
      )}
    </>
  );
}
