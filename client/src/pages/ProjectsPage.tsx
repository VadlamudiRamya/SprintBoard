import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, type Project } from '../api.ts';
import { Dialog } from '../components/Dialog.tsx';
import { useAction, useResource } from '../hooks.ts';

export function ProjectsPage() {
  const { data, error, reload } = useResource<Project[]>('/projects');
  const action = useAction(reload);
  const [creating, setCreating] = useState(false);
  return (
    <>
      <div className="row">
        <h1>Projects</h1>
        <span className="spacer" />
        <button onClick={() => { action.clearError(); setCreating(true); }}>New project</button>
      </div>
      {error && <p className="error">{error}</p>}
      {data?.length === 0 && <p className="muted">No projects yet. Create one, or ask an owner to add you.</p>}
      <div className="grid">
        {data?.map((p) => (
          <Link key={p.id} to={`/projects/${p.id}`} className="card project">
            <h2>{p.name}</h2>
            <p className="muted">{p.description || 'No description'}</p>
            <progress value={p.doneCount} max={p.taskCount || 1} />
            <small>{p.doneCount} of {p.taskCount} tasks done · {p.role}{p.status === 'archived' && ' · archived'}</small>
          </Link>
        ))}
      </div>
      {creating && (
        <Dialog title="New project" error={action.error} onClose={() => setCreating(false)}
          onSubmit={async (f) => { if (await action.run(() => api('POST', '/projects', f))) setCreating(false); }}>
          <label>Name<input name="name" required maxLength={150} /></label>
          <label>Description<textarea name="description" rows={3} maxLength={5000} /></label>
        </Dialog>
      )}
    </>
  );
}
