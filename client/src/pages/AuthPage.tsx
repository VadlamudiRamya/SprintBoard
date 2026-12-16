import { useState, type FormEvent } from 'react';
import { api, type User } from '../api.ts';

export function AuthPage({ onSignedIn }: { onSignedIn: (u: User) => void }) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    const body = Object.fromEntries([...new FormData(e.currentTarget)].filter(([, v]) => v !== ''));
    try {
      onSignedIn(await api<User>('POST', `/auth/${mode}`, body));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="auth card">
      <div className="auth-header">
        <span className="brand">Sprintboard</span>
        <p className="muted">Projects, user stories, sprints, and tasks for small teams.</p>
      </div>
      <div className="segmented auth-switch" role="tablist">
        <button type="button" role="tab" aria-selected={mode === 'login'}
          className={mode === 'login' ? '' : 'ghost'}
          onClick={() => { setMode('login'); setError(''); }}>
          Sign in
        </button>
        <button type="button" role="tab" aria-selected={mode === 'register'}
          className={mode === 'register' ? '' : 'ghost'}
          onClick={() => { setMode('register'); setError(''); }}>
          Create account
        </button>
      </div>
      <form onSubmit={submit}>
        {mode === 'register' && (
          <label>Name<input name="name" required maxLength={80} placeholder="Your full name" autoComplete="name" /></label>
        )}
        <label>Email
          <input name="email" type="email" required placeholder="you@example.com" autoComplete="email"
            value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label>Password
          <input name="password" type="password" required minLength={mode === 'register' ? 10 : 1}
            placeholder={mode === 'register' ? 'At least 10 characters' : 'Your password'}
            autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
            value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        {mode === 'register' && (
          <label>Registration code <span className="muted">(optional)</span>
            <input name="registrationCode" placeholder="Only if your workspace requires one" />
          </label>
        )}
        {error && <p className="error alert-error" role="alert">{error}</p>}
        <button type="submit" disabled={submitting}>
          {submitting ? 'Please wait…' : mode === 'login' ? 'Sign in' : 'Create account'}
        </button>
      </form>
      {mode === 'login' && (
        <div className="auth-demo">
          <small className="muted">Demo account: <code>asha@example.com</code></small>
          <button type="button" className="link" onClick={() => { setEmail('asha@example.com'); setPassword('demo-password-1'); setError(''); }}>
            Fill demo
          </button>
        </div>
      )}
    </div>
  );
}
