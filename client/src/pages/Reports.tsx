/** Requests a report and receives live completion updates via SSE (with visibility-aware fallback). */
import { useCallback, useEffect, useState } from 'react';
import { api, apiPaged, label, type Report } from '../api.ts';
import { useAction, useLiveEvent } from '../hooks.ts';

export function Reports({ projectId }: { projectId: number }) {
  const [limit, setLimit] = useState(10);
  const [data, setData] = useState<Report[]>();
  const [total, setTotal] = useState(0);
  const [error, setError] = useState('');

  const reload = useCallback(async () => {
    try {
      const res = await apiPaged<Report[]>(`/projects/${projectId}/reports?limit=${limit}&offset=0`);
      setData(res.items);
      setTotal(res.total ?? res.items.length);
      setError('');
    } catch (e) {
      setError((e as Error).message);
    }
  }, [projectId, limit]);

  useEffect(() => {
    void reload();
  }, [reload]);

  useLiveEvent((event) => {
    if (event.type === 'report.updated' && event.projectId === projectId) void reload();
  });

  const action = useAction(reload);
  const waiting = data?.some((r) => r.status === 'queued');
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') void reload();
    }, 5000);
    return () => clearInterval(timer);
  }, [waiting, reload]);

  return (
    <>
      <button onClick={() => action.run(() => api('POST', `/projects/${projectId}/reports`))}>Generate report</button>
      {(error || action.error) && <p className="error">{error || action.error}</p>}
      {data?.length === 0 && <p className="muted">No reports yet.</p>}
      {data?.map((r) => (
        <section key={r.id} className="card report">
          <div className="row">
            <strong>Report #{r.id}</strong>
            <span className={`badge ${r.status}`}>{label(r.status)}</span>
            <small className="muted">{new Date(r.createdAt).toLocaleString()}</small>
          </div>
          {r.status === 'queued' && <p className="muted">Working in the background… {r.attempts > 1 && `retry ${r.attempts}`}</p>}
          {r.status === 'failed' && (
            <p className="error">{r.error} <button onClick={() => action.run(() => api('POST', `/reports/${r.id}/retry`))}>Retry</button></p>
          )}
          {r.result && (
            <>
              <div className="stats">
                <div><b>{r.result.tasks.completionPercent}%</b>tasks done</div>
                <div><b>{r.result.stories.donePoints}/{r.result.stories.totalPoints}</b>story points done</div>
                <div><b>{r.result.tasks.overdue.length}</b>overdue</div>
                <div><b>{r.result.tasks.byStatus.blocked}</b>blocked</div>
                <div><b>{r.result.tasks.unassigned}</b>unassigned</div>
              </div>
              <table>
                <thead><tr><th>Member</th><th>Open</th><th>Done</th></tr></thead>
                <tbody>{r.result.workload.map((w) => <tr key={w.name}><td>{w.name}</td><td>{w.open}</td><td>{w.done}</td></tr>)}</tbody>
              </table>
              {r.result.tasks.overdue.length > 0 && (
                <p><strong>Overdue:</strong> {r.result.tasks.overdue.map((t) => `${t.title} (${t.dueDate})`).join(', ')}</p>
              )}
            </>
          )}
        </section>
      ))}
      {data && data.length < total && (
        <p><button className="ghost" onClick={() => setLimit((l) => l + 10)}>
          Show older reports ({total - data.length} remaining)
        </button></p>
      )}
    </>
  );
}
