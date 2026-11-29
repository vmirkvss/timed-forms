import { useCallback, useEffect, useState } from 'react';
import { createForm, deleteForm, duplicateForm, listForms, type FormListItem } from './api';
import { navigate } from '../router';
import { defaultContent } from '../lib/defaults';
import { ErrorBox, formatDate, Modal, useConfirm } from './ui';
import { htmlToImportText, parseFormText } from '../lib/importer';
import { useMe } from './session';

export function Dashboard() {
  const [forms, setForms] = useState<FormListItem[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [confirm, confirmDialog] = useConfirm();
  const me = useMe();

  const load = useCallback(() => {
    setError('');
    listForms()
      .then(setForms)
      .catch((e: Error) => setError(e.message));
  }, []);

  useEffect(load, [load]);

  const run = async (fn: () => Promise<string>) => {
    setBusy(true);
    setError('');
    try {
      const id = await fn();
      navigate(`/forms/${id}/edit`);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  const createBlank = () => run(() => createForm('New form', defaultContent('en')));
  const createTemplate = () =>
    run(async () => {
      const { buildReadingStudy } = await import('../templates/readingStudy');
      const t = buildReadingStudy();
      return createForm(t.title, t.content, t.keys);
    });

  return (
    <main className="container">
      <div className="page-head">
        <h1 className="h1">My forms</h1>
        <div className="row gap-8">
          <button type="button" className="btn btn-secondary" onClick={() => setImportOpen(true)} disabled={busy}>
            Import from text
          </button>
          <button type="button" className="btn btn-primary" onClick={createBlank} disabled={busy}>
            New form
          </button>
        </div>
      </div>

      {error && <ErrorBox message={error} onRetry={load} />}

      {forms === null && !error && <div className="skeleton-list" aria-busy="true" />}

      {forms && forms.length === 0 && (
        <div className="empty">
          <p>No forms yet.</p>
          <p className="muted">
            Create an empty form or start from the ready-made reading mode study questionnaire: 10 pages, with timers
            already set on the texts and questions.
          </p>
          <div className="row gap-8 wrap">
            <button type="button" className="btn btn-primary" onClick={createTemplate} disabled={busy}>
              Create from the study questionnaire
            </button>
            <button type="button" className="btn btn-secondary" onClick={createBlank} disabled={busy}>
              Empty form
            </button>
          </div>
        </div>
      )}

      {forms && forms.length > 0 && (
        <>
          <ul className="form-list">
            {forms.map((f) => (
              <li key={f.id} className="form-row">
                <a className="form-row-main" href={`#/forms/${f.id}/edit`}>
                  <span className="form-row-title">{f.title || 'Untitled'}</span>
                  <span className="form-row-meta">
                    <span className={'chip ' + (f.published ? 'chip-on' : '')}>
                      {f.published ? 'Accepting responses' : 'Draft'}
                    </span>
                    {f.owner_id !== me.id && <span className="chip">Shared with you</span>}
                    <span className="muted small">Edited {formatDate(f.updated_at)}</span>
                  </span>
                </a>
                <a className="form-row-count" href={`#/forms/${f.id}/responses`}>
                  <strong>{f.responses}</strong>
                  <span className="muted small">{plural(f.responses, 'response', 'responses', 'responses')}</span>
                </a>
                <div className="form-row-actions">
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    disabled={busy}
                    onClick={() => run(() => duplicateForm(f.id))}
                  >
                    Copy
                  </button>
                  {f.owner_id === me.id && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm text-danger"
                    onClick={() =>
                      confirm({
                        title: 'Delete form?',
                        text: `“${f.title}” and all ${f.responses} ${plural(f.responses, 'response', 'responses', 'responses')} will be permanently deleted.`,
                        action: 'Delete',
                        danger: true,
                        run: async () => {
                          await deleteForm(f.id);
                          setForms((list) => list?.filter((x) => x.id !== f.id) ?? null);
                        },
                      })
                    }
                  >
                    Delete
                  </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
          <p className="muted small mt-16">
            <button type="button" className="link" onClick={createTemplate} disabled={busy}>
              Create another form from the reading mode study questionnaire
            </button>
          </p>
        </>
      )}

      <ImportDialog
        open={importOpen}
        onClose={() => setImportOpen(false)}
        onCreate={(title, text) =>
          run(async () => {
            const { content } = parseFormText(text, 'en');
            return createForm(title, content);
          })
        }
      />
      {confirmDialog}
    </main>
  );
}

function ImportDialog({
  open,
  onClose,
  onCreate,
}: {
  open: boolean;
  onClose: () => void;
  onCreate: (title: string, text: string) => void;
}) {
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const parsed = text.trim() ? parseFormText(text) : null;

  return (
    <Modal
      open={open}
      wide
      title="Import from text"
      onClose={onClose}
      footer={
        <>
          <span className="muted small grow">
            {parsed
              ? `Pages: ${parsed.content.pages.length}, questions: ${parsed.questionCount}, timed: ${parsed.content.pages.filter((p) => p.timed).length}`
              : ''}
          </span>
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={!parsed}
            onClick={() => onCreate(title.trim() || 'Imported form', text)}
          >
            Create draft
          </button>
        </>
      }
    >
      <div className="stack">
        <label className="field">
          <span className="field-label">Form title</span>
          <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <label className="field">
          <span className="field-label">Questionnaire text</span>
          <textarea
            className="input textarea mono-sm"
            rows={12}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onPaste={(e) => {
              const html = e.clipboardData.getData('text/html');
              if (html && /<(li|p)[\s>]/i.test(html)) {
                e.preventDefault();
                const converted = htmlToImportText(html);
                const el = e.currentTarget;
                const next = el.value.slice(0, el.selectionStart) + converted + el.value.slice(el.selectionEnd);
                setText(next);
              }
            }}
          />
        </label>
        <div className="help">
          <p>You can paste text straight from Google Docs. Markup rules:</p>
          <ul>
            <li>
              a line <code>СЛЕД СТР</code> or <code>---</code> starts a new page; everything before a line{' '}
              <code>ОТСЮДА НАЧИНАТЬ</code> is skipped;
            </li>
            <li>
              lines starting with <code>*</code>, <code>-</code> or <code>A.</code> under a question become answer options;
            </li>
            <li>
              <code>Open-ended question.</code> under a question makes it a free-text question;
            </li>
            <li>if a page contains “will be timed”, the next page is timed;</li>
            <li>a short first line starting with a lowercase letter is a service label and is not shown to participants.</li>
          </ul>
          <p>You can adjust everything in the builder after importing.</p>
        </div>
      </div>
    </Modal>
  );
}

export function plural(n: number, one: string, _few: string, many: string): string {
  return n === 1 ? one : many;
}
