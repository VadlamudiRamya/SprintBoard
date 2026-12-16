import { useState } from 'react';
import type { User } from '../api.ts';
import { useTheme } from '../hooks.ts';
import { AuthPage } from './AuthPage.tsx';

const FEATURES = [
  ['Clear hierarchy', 'Break projects into user stories, and stories into tasks with owners and due dates.'],
  ['Sprints & burndown', 'Plan active sprints from your backlog and track pace with a live burndown chart.'],
  ['Visual board', 'Drag tasks from To do to Done with instant optimistic updates and live sync.'],
  ['Progress & activity', 'Generate background reports, inspect activity timelines, and receive live reminders.'],
];

export function LandingPage({ onSignedIn }: { onSignedIn: (u: User) => void }) {
  const [signingIn, setSigningIn] = useState(false);
  const { theme, cycleTheme } = useTheme();
  const themeLabel = theme === 'system' ? 'Auto' : theme === 'dark' ? 'Dark' : 'Light';

  if (signingIn) {
    return (
      <div className="auth-shell">
        <div className="row auth-topbar">
          <button className="ghost small-btn" onClick={() => setSigningIn(false)}>← Back to home</button>
          <span className="spacer" />
          <button className="ghost small-btn" onClick={cycleTheme}>Theme: {themeLabel}</button>
        </div>
        <AuthPage onSignedIn={onSignedIn} />
      </div>
    );
  }
  return (
    <div className="landing">
      <header className="row landing-header">
        <span className="brand">Sprintboard</span>
        <span className="spacer" />
        <button className="ghost small-btn" onClick={cycleTheme}>Theme: {themeLabel}</button>
        <button className="ghost" onClick={() => setSigningIn(true)}>Sign in</button>
      </header>
      <section className="hero">
        <span className="badge in_progress">Agile PM for small teams</span>
        <h1>Plan sprints without the clutter</h1>
        <p className="muted">Stories, Kanban board, burndown charts, live updates, and background reports for teams of 3 to 10.</p>
        <div className="row" style={{ justifyContent: 'center', marginTop: 20 }}>
          <button className="cta" onClick={() => setSigningIn(true)}>Get started</button>
        </div>
      </section>
      <div className="grid">
        {FEATURES.map(([title, text]) => (
          <div key={title} className="card feature-card"><h2>{title}</h2><p className="muted">{text}</p></div>
        ))}
      </div>
      <footer className="muted">Built with React, Express and SQLite.</footer>
    </div>
  );
}
