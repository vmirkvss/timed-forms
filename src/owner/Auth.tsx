import { useState, type FormEvent } from 'react';
import { supabase } from './api';

type Mode = 'in' | 'up' | 'reset';

function redirectUrl(): string {
  return window.location.origin + window.location.pathname;
}

function authError(msg: string): string {
  if (/Invalid login credentials/i.test(msg)) return 'Wrong email or password.';
  if (/Email not confirmed/i.test(msg)) return 'Email is not confirmed. Open the confirmation link from the email.';
  if (/already registered/i.test(msg)) return 'This email is already registered. Please sign in.';
  if (/Password should be/i.test(msg)) return 'Password is too short: at least 6 characters.';
  if (/rate limit/i.test(msg)) return 'Too many attempts. Please wait a minute.';
  if (/fetch/i.test(msg)) return 'No connection to the server.';
  return msg;
}

export function AuthScreen() {
  const [mode, setMode] = useState<Mode>('in');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    setInfo('');
    try {
      if (mode === 'in') {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
      } else if (mode === 'up') {
        const { data, error } = await supabase.auth.signUp({
          email,
          password,
          options: { emailRedirectTo: redirectUrl() },
        });
        if (error) throw error;
        if (!data.session) setInfo('We sent you an email with a confirmation link. Open it in this same browser.');
      } else {
        const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: redirectUrl() });
        if (error) throw error;
        setInfo('If this email is registered, we sent it a link to reset the password.');
      }
    } catch (err) {
      setError(authError((err as Error).message));
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="auth">
      <section className="auth-intro">
        <div className="brand brand-lg">
          <span className="brand-mark" aria-hidden="true" />
          Timed Forms
        </div>
        <p className="auth-lead">
          Forms and questionnaires with a stopwatch on selected pages. Built for reading research: reading time
          and answering time are recorded for every participant.
        </p>
        <ul className="auth-points">
          <li>Turn the stopwatch on page by page; participants do not see it</li>
          <li>Answers, times and scores for every participant</li>
          <li>Group comparison and CSV export for Excel and SPSS</li>
        </ul>
      </section>

      <section className="auth-card" aria-labelledby="auth-title">
        <h1 id="auth-title" className="h2">
          {mode === 'in' ? 'Sign in' : mode === 'up' ? 'Create account' : 'Reset password'}
        </h1>
        <form onSubmit={submit} className="stack">
          <label className="field">
            <span className="field-label">Email</span>
            <input
              className="input"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>
          {mode !== 'reset' && (
            <label className="field">
              <span className="field-label">Password</span>
              <input
                className="input"
                type="password"
                autoComplete={mode === 'in' ? 'current-password' : 'new-password'}
                minLength={6}
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </label>
          )}
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          {info && (
            <p className="form-info" role="status">
              {info}
            </p>
          )}
          <button className="btn btn-primary btn-block" type="submit" disabled={busy}>
            {busy ? 'Please wait…' : mode === 'in' ? 'Sign in' : mode === 'up' ? 'Create account' : 'Send link'}
          </button>
        </form>
        <div className="auth-switch">
          {mode === 'in' ? (
            <>
              <button type="button" className="link" onClick={() => setMode('up')}>
                Create account
              </button>
              <button type="button" className="link" onClick={() => setMode('reset')}>
                Forgot password?
              </button>
            </>
          ) : (
            <button type="button" className="link" onClick={() => setMode('in')}>
              I already have an account
            </button>
          )}
        </div>
      </section>
    </main>
  );
}

export function NewPasswordScreen({ onDone }: { onDone: () => void }) {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    const { error } = await supabase.auth.updateUser({ password });
    setBusy(false);
    if (error) setError(authError(error.message));
    else {
      onDone();
      window.location.reload();
    }
  };

  return (
    <main className="center-page">
      <section className="auth-card">
        <h1 className="h2">New password</h1>
        <form onSubmit={submit} className="stack">
          <label className="field">
            <span className="field-label">Password</span>
            <input
              className="input"
              type="password"
              autoComplete="new-password"
              minLength={6}
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
          {error && <p className="form-error">{error}</p>}
          <button className="btn btn-primary btn-block" disabled={busy}>
            Save
          </button>
        </form>
      </section>
    </main>
  );
}
