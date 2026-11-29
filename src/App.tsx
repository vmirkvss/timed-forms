import { lazy, Suspense } from 'react';
import { match, usePath } from './router';
import { isConfigured } from './lib/config';

const RunnerPage = lazy(() => import('./participant/RunnerPage'));
const OwnerApp = lazy(() => import('./owner/OwnerApp'));

export function App() {
  const path = usePath();

  if (!isConfigured) {
    return (
      <main className="center-page">
        <div className="notice">
          <h1>Не настроено подключение к базе</h1>
          <p>
            Укажите <code>VITE_SUPABASE_URL</code> и <code>VITE_SUPABASE_ANON_KEY</code> (см. README).
          </p>
        </div>
      </main>
    );
  }

  const fill = match('/f/:id', path);
  return (
    <Suspense fallback={<div className="page-loading" aria-busy="true" />}>
      {fill ? <RunnerPage key={fill.id} formId={fill.id} /> : <OwnerApp path={path} />}
    </Suspense>
  );
}
