import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, type NotificationsResponse } from '../api.ts';
import { useLiveEvent, useResource } from '../hooks.ts';

export function Notifications() {
  const [limit, setLimit] = useState(20);
  const { data, reload } = useResource<NotificationsResponse>(`/notifications?limit=${limit}&offset=0`, 30_000);
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useLiveEvent((event) => {
    if (event.type === 'notification.created') void reload();
  });

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const total = data?.total ?? data?.items.length ?? 0;

  return (
    <div className="notes" ref={rootRef}>
      <button className="ghost" aria-expanded={open} onClick={() => setOpen(!open)}>
        Notifications {!!data?.unread && <span className="count">{data.unread}</span>}
      </button>
      {open && (
        <div className="popover">
          {!!data?.unread && (
            <button className="link" onClick={() => api('POST', '/notifications/read-all').then(reload)}>
              Mark all as read
            </button>
          )}
          {data?.items.length === 0 && <p className="muted">Nothing yet.</p>}
          <ul>
            {data?.items.map((n) => (
              <li key={n.id} className={n.readAt ? 'muted' : ''}>
                <Link to={`/projects/${n.projectId}`} onClick={() => setOpen(false)}>{n.message}</Link>
                <small>{new Date(n.createdAt).toLocaleString()}</small>
              </li>
            ))}
          </ul>
          {data && data.items.length < total && (
            <button className="link" style={{ marginTop: 8 }} onClick={() => setLimit((l) => l + 20)}>
              Load more ({total - data.items.length} older)
            </button>
          )}
        </div>
      )}
    </div>
  );
}
