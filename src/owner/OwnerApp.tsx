import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { changePassword, supabase } from './api';
import { MeContext } from './session';
import { Modal } from './ui';
import { match, navigate } from '../router';
import { AuthScreen, NewPasswordScreen } from './Auth';
import { Dashboard } from './Dashboard';
import { Builder } from './Builder';
import { Responses } from './Responses';
import { PreviewPage } from './PreviewPage';

type AuthState = { kind: 'loading' } | { kind: 'out' } | { kind: 'in'; session: Session } | { kind: 'recovery' };

export default function OwnerApp({ path }: { path: string }) {
  const [auth, setAuth] = useState<AuthState>({ kind: 'loading' });
  const [accountOpen, setAccountOpen] = useState(false);

  useEffect(() => {
    let alive = true;
    supabase.auth.getSession().then(({ data }) => {
      if (!alive) return;
      setAuth(data.session ? { kind: 'in', session: data.session } : { kind: 'out' });
      cleanAuthParams();
    });
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY') setAuth({ kind: 'recovery' });
      else setAuth(session ? { kind: 'in', session } : { kind: 'out' });
    });
    return () => {
      alive = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    document.title = 'Timed Forms';
  }, [path]);

  if (auth.kind === 'loading') return <div className="page-loading" aria-busy="true" />;
  if (auth.kind === 'recovery') return <NewPasswordScreen onDone={() => navigate('/', true)} />;
  if (auth.kind === 'out') return <AuthScreen />;

  const email = auth.session.user.email ?? '';
  const me = { id: auth.session.user.id, email };
  let m: Record<string, string> | null;

  if ((m = match('/forms/:id/preview', path)))
    return (
      <MeContext.Provider value={me}>
        <PreviewPage key={m.id} formId={m.id} />
      </MeContext.Provider>
    );

  let body: ReactNode;
  if ((m = match('/forms/:id/edit', path))) body = <Builder key={m.id} formId={m.id} />;
  else if ((m = match('/forms/:id/responses/:rid', path)))
    body = <Responses key={m.id} formId={m.id} responseId={m.rid} />;
  else if ((m = match('/forms/:id/responses', path))) body = <Responses key={m.id} formId={m.id} />;
  else body = <Dashboard />;

  return (
    <MeContext.Provider value={me}>
    <div className="app">
      <header className="topbar">
        <a className="brand" href="#/">
          <span className="brand-mark" aria-hidden="true" />
          Timed Forms
        </a>
        <div className="topbar-right">
          <button type="button" className="btn btn-ghost btn-sm topbar-email" onClick={() => setAccountOpen(true)} title="Account">
            {email}
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => void supabase.auth.signOut()}>
            Sign out
          </button>
        </div>
      </header>
      {body}
      <AccountDialog open={accountOpen} onClose={() => setAccountOpen(false)} email={email} />
    </div>
    </MeContext.Provider>
  );
}

function AccountDialog({ open, onClose, email }: { open: boolean; onClose: () => void; email: string }) {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

  const close = () => {
    setPassword('');
    setError('');
    setDone(false);
    onClose();
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await changePassword(password);
      setDone(true);
      setPassword('');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={open} onClose={close} title="Account">
      <form className="stack" onSubmit={submit}>
        <p className="muted small">{email}</p>
        <label className="field">
          <span className="field-label">New password</span>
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
        {done && <p className="form-info">Password changed.</p>}
        <div className="row gap-8">
          <button className="btn btn-primary" type="submit" disabled={busy}>
            Change password
          </button>
          <button className="btn btn-secondary" type="button" onClick={close}>
            Close
          </button>
        </div>
      </form>
    </Modal>
  );
}

/** Remove ?code=... left by the email confirmation link (PKCE flow). */
function cleanAuthParams() {
  const url = new URL(window.location.href);
  if (url.searchParams.has('code') || url.searchParams.has('error')) {
    url.searchParams.delete('code');
    url.searchParams.delete('error');
    url.searchParams.delete('error_code');
    url.searchParams.delete('error_description');
    window.history.replaceState(null, '', url.pathname + (url.search === '?' ? '' : url.search) + url.hash);
  }
}
