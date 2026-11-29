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
          <h1>Database connection is not configured</h1>
          <p>
            Set <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_ANON_KEY</code> (see README).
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
