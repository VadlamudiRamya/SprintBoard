import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { Link, NavLink, Route, Routes, useNavigate } from 'react-router-dom';
import { api, label, type SearchResults, type User } from './api.ts';
import { Notifications } from './components/Notifications.tsx';
import { useDebouncedValue, useLiveConnection, useTheme } from './hooks.ts';

const LandingPage = lazy(() => import('./pages/LandingPage.tsx').then((m) => ({ default: m.LandingPage })));
const MyWorkPage = lazy(() => import('./pages/MyWorkPage.tsx').then((m) => ({ default: m.MyWorkPage })));
const ProjectPage = lazy(() => import('./pages/ProjectPage.tsx').then((m) => ({ default: m.ProjectPage })));
const ProjectsPage = lazy(() => import('./pages/ProjectsPage.tsx').then((m) => ({ default: m.ProjectsPage })));

function GlobalSearchDialog({ onClose }: { onClose: () => void }) {
  const [q, setQ] = useState('');
  const debounced = useDebouncedValue(q.trim(), 160);
  const [results, setResults] = useState<SearchResults | null>(null);
  const [loading, setLoading] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const navigate = useNavigate();

  useEffect(() => {
    dialogRef.current?.showModal();
  }, []);

  useEffect(() => {
    if (!debounced) {
      setResults(null);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    api<SearchResults>('GET', `/search?q=${encodeURIComponent(debounced)}&limit=8`)
      .then((res) => { if (!cancelled) setResults(res); })
      .catch(() => { if (!cancelled) setResults(null); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [debounced]);

  const jump = (to: string) => {
    onClose();
    navigate(to);
  };

  return (
    <dialog ref={dialogRef} onClose={onClose} className="search-dialog">
      <div className="row" style={{ marginBottom: 10 }}>
        <input type="search" autoFocus placeholder="Search projects, stories, or tasks…" aria-label="Global search"
          value={q} onChange={(e) => setQ(e.target.value)} />
        <button type="button" className="ghost" onClick={onClose}>Esc</button>
      </div>
      {loading && <p className="muted">Searching…</p>}
      {!loading && debounced && results && (
        <div className="search-results">
          {results.projects.length === 0 && results.stories.length === 0 && results.tasks.length === 0 && (
            <p className="muted">No matching projects, stories, or tasks.</p>
          )}
          {results.projects.length > 0 && (
            <>
              <h3>Projects</h3>
              <ul className="list">
                {results.projects.map((p) => (
                  <li key={p.id}>
                    <button type="button" className="link" onClick={() => jump(`/projects/${p.id}`)}>{p.name}</button>
                    <span className="spacer" />
                    <span className="badge">{p.status}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
          {results.stories.length > 0 && (
            <>
              <h3>User stories</h3>
              <ul className="list">
                {results.stories.map((s) => (
                  <li key={s.id}>
                    <button type="button" className="link" onClick={() => jump(`/projects/${s.projectId}?tab=Backlog`)}>{s.title}</button>
                    <span className="muted">{s.projectName}</span>
                    <span className="spacer" />
                    <span className={`badge ${s.status}`}>{label(s.status)}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
          {results.tasks.length > 0 && (
            <>
              <h3>Tasks</h3>
              <ul className="list">
                {results.tasks.map((t) => (
                  <li key={t.id}>
                    <button type="button" className="link" onClick={() => jump(`/projects/${t.projectId}?tab=Board&task=${t.id}`)}>{t.title}</button>
                    <span className="muted">{t.projectName} › {t.storyTitle}</span>
                    <span className="spacer" />
                    <span className={`badge ${t.status}`}>{label(t.status)}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
    </dialog>
  );
}

export function App() {
  const [user, setUser] = useState<User | null>();
  const [searching, setSearching] = useState(false);
  const { theme, cycleTheme } = useTheme();
  useLiveConnection(!!user);

  useEffect(() => {
    api<User>('GET', '/auth/me').then(setUser, () => setUser(null));
    const signedOut = () => setUser(null);
    window.addEventListener('signed-out', signedOut);
    return () => window.removeEventListener('signed-out', signedOut);
  }, []);

  useEffect(() => {
    if (!user) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearching((open) => !open);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [user]);

  if (user === undefined) return <p className="center muted">Loading…</p>;
  if (!user) {
    return (
      <Suspense fallback={<p className="center muted">Loading…</p>}>
        <LandingPage onSignedIn={setUser} />
      </Suspense>
    );
  }

  return (
    <>
      <header className="topbar">
        <Link to="/" className="brand">Sprintboard</Link>
        <nav>
          <NavLink to="/" end>Projects</NavLink>
          <NavLink to="/my-work">My work</NavLink>
          <a href="/api/docs/" target="_blank" rel="noreferrer">API docs</a>
        </nav>
        <button className="ghost small-btn" onClick={() => setSearching(true)} title="Quick search (Ctrl+K)">
          Search <kbd>Ctrl+K</kbd>
        </button>
        <button className="ghost small-btn" onClick={cycleTheme} title="Switch theme">
          Theme: {theme === 'system' ? 'Auto' : theme === 'dark' ? 'Dark' : 'Light'}
        </button>
        <Notifications />
        <span className="who"><span className="avatar" aria-hidden="true">{user.name.slice(0, 1).toUpperCase()}</span>{user.name}</span>
        <button className="ghost small-btn" onClick={() => api('POST', '/auth/logout').then(() => setUser(null))}>Sign out</button>
      </header>
      <main>
        <Suspense fallback={<p className="muted">Loading…</p>}>
          <Routes>
            <Route path="/" element={<ProjectsPage />} />
            <Route path="/my-work" element={<MyWorkPage />} />
            <Route path="/projects/:projectId" element={<ProjectPage me={user} />} />
            <Route path="*" element={<p>Page not found.</p>} />
          </Routes>
        </Suspense>
      </main>
      {searching && <GlobalSearchDialog onClose={() => setSearching(false)} />}
    </>
  );
}
