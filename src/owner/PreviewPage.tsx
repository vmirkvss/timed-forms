import { useEffect, useState } from 'react';
import { getForm } from './api';
import { Runner } from '../participant/Runner';
import { navigate } from '../router';
import type { FormRow } from '../lib/types';
import { ErrorBox } from './ui';

export function PreviewPage({ formId }: { formId: string }) {
  const [form, setForm] = useState<FormRow | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    getForm(formId)
      .then(({ form }) => setForm(form))
      .catch((e: Error) => setError(e.message));
  }, [formId]);

  if (error) {
    return (
      <main className="container">
        <ErrorBox message={error} />
      </main>
    );
  }
  if (!form) return <div className="page-loading" aria-busy="true" />;
  return (
    <Runner
      formId={form.id}
      title={form.title}
      content={form.content}
      preview
      onExitPreview={() => navigate(`/forms/${formId}/edit`)}
    />
  );
}
