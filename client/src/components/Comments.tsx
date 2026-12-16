import { useCallback, useEffect, useState } from 'react';
import { api, apiPaged, type Comment } from '../api.ts';
import { useAction } from '../hooks.ts';
import { QuickAdd } from './QuickAdd.tsx';

const PAGE_SIZE = 20;

export function Comments({ taskId, meId, isOwner }: { taskId: number; meId?: number; isOwner?: boolean }) {
  const [items, setItems] = useState<Comment[]>([]);
  const [total, setTotal] = useState(0);
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [editingId, setEditingId] = useState<number>();
  const [draft, setDraft] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<number>();

  const load = useCallback(async () => {
    const res = await apiPaged<Comment[]>(`/tasks/${taskId}/comments?limit=${limit}&offset=0`);
    setItems(res.items);
    setTotal(res.total ?? res.items.length);
  }, [taskId, limit]);

  useEffect(() => {
    void load();
  }, [load]);

  const { run, error } = useAction(load);

  return (
    <section className="comments">
      <div className="row">
        <h3>Comments</h3>
        {total > 0 && <small className="muted">({total})</small>}
      </div>
      {items.length === 0 && <p className="muted">No comments yet.</p>}
      <ul className="list">
        {items.map((c) => {
          const canEdit = meId !== undefined && c.userId === meId;
          const canDelete = canEdit || !!isOwner;
          const isEditing = editingId === c.id;
          return (
            <li key={c.id} className="comment-item">
              <div className="row comment-head">
                <strong>{c.author}</strong>
                <small className="muted">{new Date(c.createdAt).toLocaleString()}</small>
                <span className="spacer" />
                {canEdit && !isEditing && (
                  <button type="button" className="link" onClick={() => { setEditingId(c.id); setDraft(c.body); setConfirmDeleteId(undefined); }}>
                    Edit
                  </button>
                )}
                {canDelete && !isEditing && (
                  confirmDeleteId === c.id ? (
                    <span className="row">
                      <button type="button" className="link danger-text" onClick={() => void run(async () => {
                        await api('DELETE', `/comments/${c.id}`);
                        setConfirmDeleteId(undefined);
                      })}>Confirm delete</button>
                      <button type="button" className="link" onClick={() => setConfirmDeleteId(undefined)}>Cancel</button>
                    </span>
                  ) : (
                    <button type="button" className="link" onClick={() => setConfirmDeleteId(c.id)}>Delete</button>
                  )
                )}
              </div>
              {isEditing ? (
                <div className="comment-edit">
                  <textarea value={draft} onChange={(e) => setDraft(e.target.value)} rows={2} maxLength={2000} aria-label="Edit comment" />
                  <div className="row">
                    <button type="button" onClick={() => void run(async () => {
                      if (!draft.trim()) return;
                      await api('PATCH', `/comments/${c.id}`, { body: draft.trim() });
                      setEditingId(undefined);
                    })}>Save</button>
                    <button type="button" className="ghost" onClick={() => setEditingId(undefined)}>Cancel</button>
                  </div>
                </div>
              ) : (
                <p>{c.body}</p>
              )}
            </li>
          );
        })}
      </ul>
      {items.length < total && (
        <p><button type="button" className="link" onClick={() => setLimit((l) => l + PAGE_SIZE)}>
          Show more comments ({total - items.length} remaining)
        </button></p>
      )}
      {error && <p className="error">{error}</p>}
      <QuickAdd placeholder="Write a comment" maxLength={2000}
        onAdd={(body) => run(() => api('POST', `/tasks/${taskId}/comments`, { body }))} />
    </section>
  );
}
