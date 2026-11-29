import { useEffect, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from './api';
import { match, navigate } from '../router';
import { AuthScreen, NewPasswordScreen } from './Auth';
import { Dashboard } from './Dashboard';
import { Builder } from './Builder';
import { Responses } from './Responses';
import { PreviewPage } from './PreviewPage';

type AuthState = { kind: 'loading' } | { kind: 'out' } | { kind: 'in'; session: Session } | { kind: 'recovery' };

export default function OwnerApp({ path }: { path: string }) {
  const [auth, setAuth] = useState<AuthState>({ kind: 'loading' });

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
  let m: Record<string, string> | null;

  if ((m = match('/forms/:id/preview', path))) return <PreviewPage key={m.id} formId={m.id} />;

  let body: ReactNode;
  if ((m = match('/forms/:id/edit', path))) body = <Builder key={m.id} formId={m.id} />;
  else if ((m = match('/forms/:id/responses/:rid', path)))
    body = <Responses key={m.id} formId={m.id} responseId={m.rid} />;
  else if ((m = match('/forms/:id/responses', path))) body = <Responses key={m.id} formId={m.id} />;
  else body = <Dashboard />;

  return (
    <div className="app">
      <header className="topbar">
        <a className="brand" href="#/">
          <span className="brand-mark" aria-hidden="true" />
          Timed Forms
        </a>
        <div className="topbar-right">
          <span className="muted small topbar-email">{email}</span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => void supabase.auth.signOut()}>
            Выйти
          </button>
        </div>
      </header>
      {body}
    </div>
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
