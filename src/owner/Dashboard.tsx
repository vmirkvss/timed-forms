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

  const createBlank = () => run(() => createForm('Новая форма', defaultContent('en')));
  const createTemplate = () =>
    run(async () => {
      const { buildReadingStudy } = await import('../templates/readingStudy');
      const t = buildReadingStudy();
      return createForm(t.title, t.content, t.keys);
    });

  return (
    <main className="container">
      <div className="page-head">
        <h1 className="h1">Мои формы</h1>
        <div className="row gap-8">
          <button type="button" className="btn btn-secondary" onClick={() => setImportOpen(true)} disabled={busy}>
            Импорт из текста
          </button>
          <button type="button" className="btn btn-primary" onClick={createBlank} disabled={busy}>
            Новая форма
          </button>
        </div>
      </div>

      {error && <ErrorBox message={error} onRetry={load} />}

      {forms === null && !error && <div className="skeleton-list" aria-busy="true" />}

      {forms && forms.length === 0 && (
        <div className="empty">
          <p>Форм пока нет.</p>
          <p className="muted">
            Создайте пустую форму или начните с готового опросника исследования режима чтения: 10 страниц, таймер на
            текстах и вопросах уже настроен.
          </p>
          <div className="row gap-8 wrap">
            <button type="button" className="btn btn-primary" onClick={createTemplate} disabled={busy}>
              Создать из опросника исследования
            </button>
            <button type="button" className="btn btn-secondary" onClick={createBlank} disabled={busy}>
              Пустая форма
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
                  <span className="form-row-title">{f.title || 'Без названия'}</span>
                  <span className="form-row-meta">
                    <span className={'chip ' + (f.published ? 'chip-on' : '')}>
                      {f.published ? 'Принимает ответы' : 'Черновик'}
                    </span>
                    {f.owner_id !== me.id && <span className="chip">Совместный доступ</span>}
                    <span className="muted small">Изменена {formatDate(f.updated_at)}</span>
                  </span>
                </a>
                <a className="form-row-count" href={`#/forms/${f.id}/responses`}>
                  <strong>{f.responses}</strong>
                  <span className="muted small">{plural(f.responses, 'ответ', 'ответа', 'ответов')}</span>
                </a>
                <div className="form-row-actions">
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    disabled={busy}
                    onClick={() => run(() => duplicateForm(f.id))}
                  >
                    Копия
                  </button>
                  {f.owner_id === me.id && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm text-danger"
                    onClick={() =>
                      confirm({
                        title: 'Удалить форму?',
                        text: `«${f.title}» и все ${f.responses} ${plural(f.responses, 'ответ', 'ответа', 'ответов')} будут удалены без возможности восстановления.`,
                        action: 'Удалить',
                        danger: true,
                        run: async () => {
                          await deleteForm(f.id);
                          setForms((list) => list?.filter((x) => x.id !== f.id) ?? null);
                        },
                      })
                    }
                  >
                    Удалить
                  </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
          <p className="muted small mt-16">
            <button type="button" className="link" onClick={createTemplate} disabled={busy}>
              Создать ещё одну форму из опросника исследования режима чтения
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
      title="Импорт из текста"
      onClose={onClose}
      footer={
        <>
          <span className="muted small grow">
            {parsed
              ? `Страниц: ${parsed.content.pages.length}, вопросов: ${parsed.questionCount}, с таймером: ${parsed.content.pages.filter((p) => p.timed).length}`
              : ''}
          </span>
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Отмена
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={!parsed}
            onClick={() => onCreate(title.trim() || 'Импортированная форма', text)}
          >
            Создать черновик
          </button>
        </>
      }
    >
      <div className="stack">
        <label className="field">
          <span className="field-label">Название формы</span>
          <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <label className="field">
          <span className="field-label">Текст опросника</span>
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
          <p>Можно вставить текст прямо из Google Docs. Правила разметки:</p>
          <ul>
            <li>
              строка <code>СЛЕД СТР</code> начинает новую страницу; всё до строки <code>ОТСЮДА НАЧИНАТЬ</code>{' '}
              пропускается;
            </li>
            <li>
              строки с <code>*</code>, <code>-</code> или <code>A.</code> под вопросом становятся вариантами ответа;
            </li>
            <li>
              <code>Open-ended question.</code> под вопросом делает его открытым;
            </li>
            <li>если на странице есть «will be timed», следующая страница будет с таймером;</li>
            <li>короткая первая строка со строчной буквы считается служебной меткой и участнику не показывается.</li>
          </ul>
          <p>После импорта всё можно поправить в конструкторе.</p>
        </div>
      </div>
    </Modal>
  );
}

export function plural(n: number, one: string, few: string, many: string): string {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
}
