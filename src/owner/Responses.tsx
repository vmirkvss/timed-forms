import { useCallback, useEffect, useMemo, useState } from 'react';
import { deleteResponse, getForm, listResponses } from './api';
import { buildLongCsv, buildWideCsv, downloadText, slug } from '../lib/csv';
import {
  answerToText,
  describe,
  formatPercent,
  formatSeconds,
  gradeAnswer,
  groupStats,
  questionStats,
  summarizeResponse,
  type QuestionStats,
  type ResponseSummary,
} from '../lib/scoring';
import { isChoice, isQuestion, OTHER_ID, type AnswerKeys, type FormRow, type ResponseRow } from '../lib/types';
import { navigate } from '../router';
import { ErrorBox, formatDate, Toggle, useConfirm } from './ui';
import { MiniHistogram, ShareBar } from './Charts';
import { plural } from './Dashboard';

type Tab = 'summary' | 'people';

interface Data {
  form: FormRow;
  keys: AnswerKeys;
  responses: ResponseRow[];
}

export function Responses({ formId, responseId }: { formId: string; responseId?: string }) {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [tab, setTab] = useState<Tab>('summary');
  const [onlyCompleted, setOnlyCompleted] = useState(true);
  const [excelRu, setExcelRu] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [{ form, keys }, responses] = await Promise.all([getForm(formId), listResponses(formId)]);
      setData({ form, keys, responses });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [formId]);

  useEffect(() => {
    void load();
  }, [load]);

  const visible = useMemo(() => {
    if (!data) return [];
    return data.responses.filter((r) => (onlyCompleted ? r.status === 'completed' : r.status !== 'declined'));
  }, [data, onlyCompleted]);

  const summaries = useMemo(
    () => (data ? visible.map((r) => summarizeResponse(data.form.content, data.keys, r)) : []),
    [data, visible],
  );

  if (error && !data) {
    return (
      <main className="container">
        <ErrorBox message={error} onRetry={() => void load()} />
      </main>
    );
  }
  if (!data) return <div className="page-loading" aria-busy="true" />;

  const { form, keys, responses } = data;

  if (responseId) {
    const r = responses.find((x) => x.id === responseId);
    return (
      <ParticipantDetail
        form={form}
        keys={keys}
        response={r}
        onDeleted={() => {
          setData({ ...data, responses: responses.filter((x) => x.id !== responseId) });
          navigate(`/forms/${formId}/responses`);
        }}
      />
    );
  }

  const counts = {
    total: responses.length,
    completed: responses.filter((r) => r.status === 'completed').length,
    declined: responses.filter((r) => r.status === 'declined').length,
    inProgress: responses.filter((r) => r.status === 'in_progress').length,
  };

  const exportCsv = (kind: 'wide' | 'long') => {
    const o = { delimiter: excelRu ? (';' as const) : (',' as const) };
    const text =
      kind === 'wide' ? buildWideCsv(form.content, keys, visible, o) : buildLongCsv(form.content, keys, visible, o);
    const date = new Date().toISOString().slice(0, 10);
    downloadText(`${slug(form.title)}_${kind === 'wide' ? 'participants' : 'pages'}_${date}.csv`, text);
  };

  return (
    <main className="container container-wide">
      <div className="page-head">
        <div>
          <a className="muted small back-link" href={`#/forms/${formId}/edit`}>
            ← К форме
          </a>
          <h1 className="h1">{form.title}</h1>
        </div>
        <div className="row gap-8 wrap">
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => void load()} disabled={loading}>
            {loading ? 'Обновление…' : 'Обновить'}
          </button>
        </div>
      </div>

      {error && <ErrorBox message={error} onRetry={() => void load()} />}

      <dl className="counts">
        <div>
          <dt>Начали</dt>
          <dd>{counts.total - counts.declined}</dd>
        </div>
        <div>
          <dt>Завершили</dt>
          <dd>{counts.completed}</dd>
        </div>
        <div>
          <dt>Не завершили</dt>
          <dd>{counts.inProgress}</dd>
        </div>
        <div>
          <dt>Отказались</dt>
          <dd>{counts.declined}</dd>
        </div>
      </dl>

      <div className="toolbar">
        <div className="tabs" role="tablist">
          <button type="button" role="tab" aria-selected={tab === 'summary'} className={'tab' + (tab === 'summary' ? ' is-on' : '')} onClick={() => setTab('summary')}>
            Сводка
          </button>
          <button type="button" role="tab" aria-selected={tab === 'people'} className={'tab' + (tab === 'people' ? ' is-on' : '')} onClick={() => setTab('people')}>
            Участники
          </button>
        </div>
        <Toggle checked={onlyCompleted} onChange={setOnlyCompleted} label="Только завершившие" />
        <span className="grow" />
        <div className="export">
          <Toggle checked={excelRu} onChange={setExcelRu} label="Для Excel (русская локаль)" />
          <button type="button" className="btn btn-secondary btn-sm" disabled={visible.length === 0} onClick={() => exportCsv('wide')}>
            CSV: участники
          </button>
          <button type="button" className="btn btn-secondary btn-sm" disabled={visible.length === 0} onClick={() => exportCsv('long')}>
            CSV: страницы
          </button>
        </div>
      </div>

      {visible.length === 0 ? (
        <div className="empty">
          <p>{onlyCompleted ? 'Завершённых прохождений пока нет.' : 'Ответов пока нет.'}</p>
          {!form.published && <p className="muted">Форма не опубликована: участники не смогут её открыть.</p>}
        </div>
      ) : tab === 'summary' ? (
        <Summary form={form} keys={keys} summaries={summaries} responses={visible} />
      ) : (
        <People form={form} summaries={summaries} />
      )}
    </main>
  );
}

function Summary({
  form,
  keys,
  summaries,
  responses,
}: {
  form: FormRow;
  keys: AnswerKeys;
  summaries: ResponseSummary[];
  responses: ResponseRow[];
}) {
  const content = form.content;
  const groups = groupStats(content, summaries);
  const timedPages = content.pages.map((p, i) => ({ p, i })).filter(({ p }) => p.timed);
  const qstats = questionStats(content, keys, responses);

  return (
    <div className="stack-xl">
      {groups.length > 0 && (
        <section>
          <h2 className="h2">Сравнение групп</h2>
          <p className="muted small">
            Время на одного участника: сумма страниц группы. Точность: доля правильных ответов участника в группе.
          </p>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Группа</th>
                  <th className="num">Чтение, среднее</th>
                  <th className="num">Чтение, медиана</th>
                  <th className="num">Ответы, среднее</th>
                  <th className="num">Ответы, медиана</th>
                  <th className="num">Точность, среднее</th>
                  <th className="num">n</th>
                </tr>
              </thead>
              <tbody>
                {groups.map((g) => (
                  <tr key={g.group}>
                    <th scope="row">{g.group}</th>
                    <td className="num">{formatSeconds(g.readingMs?.mean)}</td>
                    <td className="num">{formatSeconds(g.readingMs?.median)}</td>
                    <td className="num">{formatSeconds(g.answeringMs?.mean)}</td>
                    <td className="num">{formatSeconds(g.answeringMs?.median)}</td>
                    <td className="num">{formatPercent(g.accuracy?.mean)}</td>
                    <td className="num">{Math.max(g.readingMs?.n ?? 0, g.answeringMs?.n ?? 0, g.accuracy?.n ?? 0)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {timedPages.length > 0 && (
        <section>
          <h2 className="h2">Время по страницам</h2>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Страница</th>
                  <th className="num">n</th>
                  <th className="num">Среднее</th>
                  <th className="num">Медиана</th>
                  <th className="num">Ст. откл.</th>
                  <th className="num">Мин</th>
                  <th className="num">Макс</th>
                  <th>Распределение</th>
                </tr>
              </thead>
              <tbody>
                {timedPages.map(({ p, i }) => {
                  const vals = summaries.map((s) => s.pages[i].timeMs).filter((v): v is number => v !== null);
                  const d = describe(vals);
                  return (
                    <tr key={p.id}>
                      <th scope="row">
                        <span className="muted">{i + 1}.</span> {p.label}
                        {p.group && <span className="tag ml-8">{p.group}</span>}
                      </th>
                      <td className="num">{d?.n ?? 0}</td>
                      <td className="num">{formatSeconds(d?.mean)}</td>
                      <td className="num">{formatSeconds(d?.median)}</td>
                      <td className="num">{formatSeconds(d?.sd)}</td>
                      <td className="num">{formatSeconds(d?.min)}</td>
                      <td className="num">{formatSeconds(d?.max)}</td>
                      <td>
                        <MiniHistogram values={vals} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <section>
        <h2 className="h2">Вопросы</h2>
        <div className="stack-lg">
          {qstats.map((q) => (
            <QuestionCard key={q.block.id} q={q} responses={responses} />
          ))}
        </div>
      </section>
    </div>
  );
}

function QuestionCard({ q, responses }: { q: QuestionStats; responses: ResponseRow[] }) {
  const [all, setAll] = useState(false);
  const total = q.answered || 1;
  return (
    <article className="q-card">
      <header className="q-card-head">
        <div>
          <div className="muted small">
            Стр. {q.pageIndex + 1} · {q.page.label}
          </div>
          <h3 className="h3">{q.block.title || 'Без текста'}</h3>
        </div>
        <div className="q-card-score">
          {q.correctRate !== null && (
            <>
              <strong>{formatPercent(q.correctRate)}</strong>
              <span className="muted small">правильно</span>
            </>
          )}
          <span className="muted small">
            {q.answered} {plural(q.answered, 'ответ', 'ответа', 'ответов')}
          </span>
        </div>
      </header>
      {isChoice(q.block) ? (
        <ul className="dist">
          {q.counts.map((c) => (
            <li key={c.id} className={c.correct ? 'is-correct' : ''}>
              <span className="dist-label">
                {c.label}
                {c.correct && <span className="tag tag-success ml-8">верный</span>}
              </span>
              <ShareBar share={c.count / total} correct={c.correct} />
              <span className="dist-num num">
                {c.count} <span className="muted">· {formatPercent(c.count / total)}</span>
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <TextAnswers blockId={q.block.id} responses={responses} all={all} onAll={() => setAll(true)} />
      )}
      {isChoice(q.block) && q.block.other && (
        <TextAnswers blockId={q.block.id} other responses={responses} all={all} onAll={() => setAll(true)} />
      )}
    </article>
  );
}

function TextAnswers({
  blockId,
  responses,
  all,
  onAll,
  other = false,
}: {
  blockId: string;
  responses: ResponseRow[];
  all: boolean;
  onAll: () => void;
  other?: boolean;
}) {
  const texts = responses
    .map((r) => {
      const a = r.answers?.[blockId];
      return other ? (a?.choice?.includes(OTHER_ID) ? a.other ?? '' : '') : a?.text ?? '';
    })
    .map((t) => t.trim())
    .filter(Boolean);
  if (texts.length === 0) return other ? null : <p className="muted small">Нет ответов.</p>;
  const shown = all ? texts : texts.slice(0, 8);
  return (
    <div className="text-answers">
      {other && <div className="muted small">Ответы в поле «Другое»:</div>}
      <ul>
        {shown.map((t, i) => (
          <li key={i}>{t}</li>
        ))}
      </ul>
      {!all && texts.length > shown.length && (
        <button type="button" className="link small" onClick={onAll}>
          Показать все ({texts.length})
        </button>
      )}
    </div>
  );
}

function statusText(r: ResponseRow): string {
  if (r.status === 'completed') return 'Завершено';
  if (r.status === 'declined') return 'Отказ от участия';
  return `Не завершено · стр. ${r.last_page + 1}`;
}

function People({ form, summaries }: { form: FormRow; summaries: ResponseSummary[] }) {
  const pages = form.content.pages;
  const timed = pages.map((p, i) => ({ p, i })).filter(({ p }) => p.timed);
  return (
    <div className="table-wrap">
      <table className="table table-click">
        <thead>
          <tr>
            <th className="num">№</th>
            <th>Код</th>
            <th>Дата</th>
            <th>Статус</th>
            {timed.map(({ p, i }) => (
              <th key={p.id} className="num" title={p.label}>
                {i + 1}. {p.label.length > 22 ? p.label.slice(0, 20) + '…' : p.label}
              </th>
            ))}
            <th className="num">Баллы</th>
            <th>Заметки</th>
          </tr>
        </thead>
        <tbody>
          {summaries.map((s, n) => {
            const r = s.response;
            const hidden = s.pages.some((p) => (p.hiddenMs ?? 0) > 0);
            const reloads = s.pages.some((p) => p.reloads > 0);
            const go = () => navigate(`/forms/${form.id}/responses/${r.id}`);
            return (
              <tr
                key={r.id}
                tabIndex={0}
                onClick={go}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') go();
                }}
              >
                <td className="num muted">{n + 1}</td>
                <td className="mono">{r.participant_code}</td>
                <td className="nowrap">{formatDate(r.created_at)}</td>
                <td className="nowrap">{statusText(r)}</td>
                {timed.map(({ p, i }) => (
                  <td key={p.id} className="num">
                    {formatSeconds(s.pages[i].timeMs)}
                  </td>
                ))}
                <td className="num">{s.graded ? `${s.correct} / ${s.graded}` : '—'}</td>
                <td className="small">
                  {hidden && <span className="tag tag-warn">уходил с вкладки</span>}
                  {reloads && <span className="tag tag-warn ml-4">перезагрузка</span>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function ParticipantDetail({
  form,
  keys,
  response,
  onDeleted,
}: {
  form: FormRow;
  keys: AnswerKeys;
  response: ResponseRow | undefined;
  onDeleted: () => void;
}) {
  const [confirm, confirmDialog] = useConfirm();
  const back = `#/forms/${form.id}/responses`;
  if (!response) {
    return (
      <main className="container">
        <a className="muted small back-link" href={back}>
          ← Все ответы
        </a>
        <ErrorBox message="Ответ не найден. Возможно, он удалён." />
      </main>
    );
  }
  const s = summarizeResponse(form.content, keys, response);
  return (
    <main className="container">
      <a className="muted small back-link" href={back}>
        ← Все ответы
      </a>
      <div className="page-head">
        <div>
          <h1 className="h1 mono">{response.participant_code}</h1>
          <p className="muted">
            {statusText(response)} · начало {formatDate(response.created_at)} · обновлено {formatDate(response.updated_at)}
            {s.graded > 0 && (
              <>
                {' '}
                · баллы <strong className="text-strong">{s.correct} / {s.graded}</strong>
              </>
            )}
          </p>
        </div>
        <button
          type="button"
          className="btn btn-ghost btn-sm text-danger"
          onClick={() =>
            confirm({
              title: 'Удалить ответ?',
              text: `Ответ участника ${response.participant_code} будет удалён без возможности восстановления. Это удобно для тестовых прохождений.`,
              action: 'Удалить',
              danger: true,
              run: async () => {
                await deleteResponse(response.id);
                onDeleted();
              },
            })
          }
        >
          Удалить ответ
        </button>
      </div>

      <div className="stack-lg">
        {s.pages.map((pr) => {
          const qs = pr.page.blocks.filter(isQuestion);
          if (!pr.page.timed && qs.length === 0) return null;
          const t = response.timings?.[pr.page.id];
          return (
            <section key={pr.page.id} className="panel">
              <header className="panel-head">
                <h2 className="h3">
                  <span className="muted">{pr.index + 1}.</span> {pr.page.label}
                  {pr.page.group && <span className="tag ml-8">{pr.page.group}</span>}
                </h2>
                {pr.page.timed && (
                  <div className="timing">
                    <strong className="num">{t ? formatSeconds(t.durationMs, 2) : '—'}</strong>
                    {t && t.hiddenMs > 0 && <span className="tag tag-warn">вкладка скрыта {formatSeconds(t.hiddenMs)}</span>}
                    {t && t.reloads > 0 && <span className="tag tag-warn">перезагрузок: {t.reloads}</span>}
                    {t && t.visits > 1 && <span className="tag">заходов: {t.visits}</span>}
                  </div>
                )}
              </header>
              {qs.length > 0 && (
                <ol className="answers">
                  {qs.map((b) => {
                    const a = response.answers?.[b.id];
                    const g = gradeAnswer(b, a, keys);
                    const text = answerToText(b, a);
                    const right =
                      g === false && isChoice(b)
                        ? keys[b.id].correct.map((id) => b.options.find((o) => o.id === id)?.label).filter(Boolean).join('; ')
                        : '';
                    return (
                      <li key={b.id} className={g === true ? 'is-correct' : g === false ? 'is-wrong' : ''}>
                        <div className="answer-q">{b.title}</div>
                        <div className="answer-a">
                          {g !== null && <span className="mark" aria-label={g ? 'верно' : 'неверно'}>{g ? '✓' : '✗'}</span>}
                          {text || <span className="muted">нет ответа</span>}
                        </div>
                        {right && <div className="muted small">Верный ответ: {right}</div>}
                      </li>
                    );
                  })}
                </ol>
              )}
            </section>
          );
        })}
      </div>
      {confirmDialog}
    </main>
  );
}
