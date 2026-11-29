import { useEffect, useState } from 'react';
import { fetchPublicForm, RpcError, type PublicForm } from '../lib/rest';
import { Runner } from './Runner';
import { strings } from './i18n';

type Load = { kind: 'loading' } | { kind: 'ok'; form: PublicForm } | { kind: 'missing' } | { kind: 'error' };

export default function RunnerPage({ formId }: { formId: string }) {
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const ac = new AbortController();
    fetchPublicForm(formId, ac.signal)
      .then((form) => {
        if (form) {
          document.title = form.title;
          setLoad({ kind: 'ok', form });
        } else setLoad({ kind: 'missing' });
      })
      .catch((e: unknown) => {
        if ((e as Error).name === 'AbortError') return;
        setLoad(e instanceof RpcError && e.status === 400 ? { kind: 'missing' } : { kind: 'error' });
      });
    return () => ac.abort();
  }, [formId, attempt]);

  if (load.kind === 'ok') {
    return <Runner formId={load.form.id} title={load.form.title} content={load.form.content} />;
  }

  const en = strings('en');
  const ru = strings('ru');
  return (
    <main className="center-page">
      {load.kind === 'loading' && <div className="page-loading" aria-busy="true" />}
      {load.kind === 'missing' && (
        <div className="notice">
          <p>{en.notFound}</p>
          <p className="muted">{ru.notFound}</p>
        </div>
      )}
      {load.kind === 'error' && (
        <div className="notice">
          <p>{en.loadError}</p>
          <p className="muted">{ru.loadError}</p>
          <button type="button" className="btn btn-primary" onClick={() => {
            setLoad({ kind: 'loading' });
            setAttempt((a) => a + 1);
          }}>
            {en.retryNow}
          </button>
        </div>
      )}
    </main>
  );
}
