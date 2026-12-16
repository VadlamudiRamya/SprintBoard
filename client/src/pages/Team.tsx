import { useNavigate } from 'react-router-dom';
import { api, type Tree, type User } from '../api.ts';
import { QuickAdd } from '../components/QuickAdd.tsx';
import type { ViewProps } from './Backlog.tsx';

export function Team({ tree, me, run }: { tree: Tree; me: User; run: ViewProps['run'] }) {
  const navigate = useNavigate();
  const owner = tree.role === 'owner';
  const remove = async (id: number) => {
    if (!confirm(id === me.id ? 'Leave this project?' : 'Remove this member?')) return;
    if (id !== me.id) await run(() => api('DELETE', `/projects/${tree.id}/members/${id}`));
    else await api('DELETE', `/projects/${tree.id}/members/${id}`).then(() => navigate('/'), (e) => alert(e.message));
  };
  return (
    <>
      <ul className="list card">
        {tree.members.map((m) => (
          <li key={m.id}>
            <strong>{m.name}</strong><span className="muted">{m.email}</span><span className="badge">{m.role}</span>
            <span className="spacer" />
            {(owner || m.id === me.id) && <button className="ghost" onClick={() => remove(m.id)}>{m.id === me.id ? 'Leave' : 'Remove'}</button>}
          </li>
        ))}
      </ul>
      {owner && <QuickAdd placeholder="Add a registered teammate by email"
        onAdd={(email) => run(() => api('POST', `/projects/${tree.id}/members`, { email }))} />}
    </>
  );
}
