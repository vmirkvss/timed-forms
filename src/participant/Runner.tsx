import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { participantCode, uuid } from '../lib/ids';
import { browserClock, PageTimer, type TimerState } from '../lib/timer';
import { isChoice, isQuestion, OTHER_ID, type Answers, type AnswerValue, type FormContent, type Page, type ResponseStatus } from '../lib/types';
import type { SavePayload } from '../lib/rest';
import { BlockView, Paragraphs } from './BlockView';
import { strings, type Strings } from './i18n';
import { Syncer, type SyncStatus } from './syncer';
import { storage } from '../lib/storage';

type Phase = 'running' | 'submitting' | 'done' | 'declined';

interface RunState {
  v: 1;
  responseId: string;
  code: string;
  pageIndex: number;
  answers: Answers;
  /** Lowest page index the participant may go back to. */
  barrier: number;
  seq: number;
  ackedSeq: number;
  phase: Phase;
  timer: TimerState;
}

interface Props {
  formId: string;
  title: string;
  content: FormContent;
  preview?: boolean;
  onExitPreview?: () => void;
}

const runKey = (id: string) => `tf:run:${id}`;
const doneKey = (id: string) => `tf:done:${id}`;

function freshState(): RunState {
  return {
    v: 1,
    responseId: uuid(),
    code: participantCode(),
    pageIndex: 0,
    answers: {},
    barrier: 0,
    seq: 0,
    ackedSeq: 0,
    phase: 'running',
    timer: { records: {}, active: null },
  };
}

function loadState(formId: string, pages: number): RunState | null {
  const s = storage.getJSON<RunState>(runKey(formId));
  if (!s || s.v !== 1 || typeof s.responseId !== 'string') return null;
  if (s.phase !== 'running' && s.phase !== 'submitting') return null;
  if (!(s.pageIndex >= 0 && s.pageIndex < pages)) return null;
  return s;
}

function deviceMeta(): Record<string, unknown> {
  const w = window.innerWidth;
  return {
    device: w < 768 ? 'mobile' : 'desktop',
    viewport: `${w}x${window.innerHeight}`,
    lang: navigator.language,
    tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
  };
}

export function validatePage(page: Page, answers: Answers, t: Strings): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const b of page.blocks) {
    if (!isQuestion(b)) continue;
    const a = answers[b.id];
    if (isChoice(b)) {
      const chosen = a?.choice ?? [];
      if (b.required && chosen.length === 0) errors[b.id] = t.required;
      else if (chosen.includes(OTHER_ID) && !(a?.other ?? '').trim()) errors[b.id] = t.specify;
    } else if (b.required && !(a?.text ?? '').trim()) {
      errors[b.id] = t.required;
    }
  }
  return errors;
}

export function Runner({ formId, title, content, preview = false, onExitPreview }: Props) {
  const pages = content.pages;
  const t = strings(content.lang);

  const [already] = useState(
    () => !preview && !content.allowMultiple && storage.get(doneKey(formId)) !== null && !loadState(formId, pages.length),
  );
  const [state, setState] = useState<RunState>(() => (!preview && loadState(formId, pages.length)) || freshState());
  const stateRef = useRef(state);
  const timerRef = useRef<PageTimer | null>(null);
  if (!timerRef.current) timerRef.current = new PageTimer(browserClock, state.timer);
  const timer = timerRef.current;
  const metaRef = useRef<Record<string, unknown> | null>(null);

  const [errors, setErrors] = useState<Record<string, string>>({});
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('idle');

  const persist = useCallback(() => {
    if (preview) return;
    const s = stateRef.current;
    if (s.phase === 'done' || s.phase === 'declined') return;
    storage.setJSON(runKey(formId), { ...s, timer: timer.snapshot() });
  }, [formId, preview, timer]);

  const update = useCallback(
    (next: RunState) => {
      stateRef.current = next;
      setState(next);
      persist();
    },
    [persist],
  );

  const syncerRef = useRef<Syncer | null>(null);
  if (!syncerRef.current && !preview) {
    syncerRef.current = new Syncer((seq) => {
      stateRef.current = { ...stateRef.current, ackedSeq: Math.max(stateRef.current.ackedSeq, seq) };
      persist();
    });
  }
  const syncer = syncerRef.current;

  const payload = useCallback(
    (s: RunState, status: ResponseStatus): SavePayload => {
      metaRef.current ??= deviceMeta();
      const declined = status === 'declined';
      return {
        id: s.responseId,
        formId,
        code: s.code,
        status,
        answers: declined ? {} : s.answers,
        timings: declined ? {} : timer.currentRecords(),
        meta: declined ? {} : metaRef.current,
        lastPage: s.pageIndex,
        seq: s.seq,
      };
    },
    [formId, timer],
  );

  const finishSubmit = useCallback(
    (s: RunState) => {
      if (!syncer) return;
      void syncer.push(payload(s, 'completed')).then(() => {
        storage.set(doneKey(formId), s.responseId);
        storage.remove(runKey(formId));
        const done = { ...stateRef.current, phase: 'done' as const };
        stateRef.current = done;
        setState(done);
      });
    },
    [formId, payload, syncer],
  );

  // Sync status subscription + resend anything not yet stored after a reload.
  useEffect(() => {
    if (!syncer) return;
    const off = syncer.subscribe(setSyncStatus);
    const s = stateRef.current;
    if (s.phase === 'submitting') finishSubmit(s);
    else if (s.phase === 'running' && s.seq > s.ackedSeq) void syncer.push(payload(s, 'in_progress'));
    return off;
  }, [syncer, finishSubmit, payload]);

  useEffect(() => () => syncerRef.current?.dispose(), []);

  // Start the stopwatch as soon as the page is in the DOM (it is painted in the
  // same frame). requestAnimationFrame is not used on purpose: it is paused in
  // background tabs, which would delay the start.
  useLayoutEffect(() => {
    if (state.phase !== 'running') return;
    window.scrollTo(0, 0);
    const page = pages[state.pageIndex];
    if (page.timed) {
      if (timer.activePage !== page.id) timer.start(page.id, document.visibilityState === 'hidden');
    } else if (timer.activePage) {
      timer.stop();
    }
    persist();
  }, [state.pageIndex, state.phase, pages, timer, persist]);

  // Visibility, focus, heartbeat, page unload.
  useEffect(() => {
    const onVis = () => {
      timer.setHidden(document.visibilityState === 'hidden');
      persist();
    };
    const onBlur = () => timer.blur();
    const onHide = () => {
      timer.beat();
      persist();
    };
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (stateRef.current.phase === 'submitting') {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    const iv = window.setInterval(() => {
      if (timer.activePage) {
        timer.beat();
        persist();
      }
    }, 1000);
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('blur', onBlur);
    window.addEventListener('pagehide', onHide);
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      window.clearInterval(iv);
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('pagehide', onHide);
      window.removeEventListener('beforeunload', onBeforeUnload);
    };
  }, [timer, persist]);

  // Move focus to the first invalid question.
  useEffect(() => {
    const first = Object.keys(errors)[0];
    if (!first) return;
    const el = document.querySelector<HTMLElement>(`[data-block="${first}"]`);
    el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    el?.querySelector<HTMLElement>('input, textarea')?.focus({ preventScroll: true });
  }, [errors]);

  const setAnswer = (blockId: string, v: AnswerValue) => {
    const s = stateRef.current;
    update({ ...s, answers: { ...s.answers, [blockId]: v } });
    if (errors[blockId]) {
      const rest = { ...errors };
      delete rest[blockId];
      setErrors(rest);
    }
  };

  const onNext = () => {
    const clickAt = performance.now();
    const s = stateRef.current;
    if (s.phase !== 'running') return;
    const page = pages[s.pageIndex];

    const errs = validatePage(page, s.answers, t);
    if (Object.keys(errs).length > 0) {
      setErrors(errs);
      return; // the stopwatch keeps running
    }
    setErrors({});

    const declined = page.blocks.some(
      (b) => isChoice(b) && b.options.some((o) => o.endsForm && s.answers[b.id]?.choice?.includes(o.id)),
    );
    if (declined) {
      timer.stop(clickAt);
      const next: RunState = { ...s, phase: 'declined', seq: s.seq + 1 };
      stateRef.current = next;
      setState(next);
      if (!preview) {
        storage.remove(runKey(formId));
        void syncer?.push(payload(next, 'declined'));
      }
      return;
    }

    if (page.timed) timer.stop(clickAt);

    if (s.pageIndex === pages.length - 1) {
      const next: RunState = { ...s, phase: preview ? 'done' : 'submitting', seq: s.seq + 1 };
      update(next);
      if (!preview) finishSubmit(next);
      return;
    }

    const next: RunState = {
      ...s,
      pageIndex: s.pageIndex + 1,
      barrier: page.noReturn ? Math.max(s.barrier, s.pageIndex + 1) : s.barrier,
      seq: s.seq + 1,
    };
    update(next);
    if (!preview) void syncer?.push(payload(next, 'in_progress'));
  };

  const onBack = () => {
    const s = stateRef.current;
    if (s.phase !== 'running' || s.pageIndex - 1 < s.barrier) return;
    if (pages[s.pageIndex].timed) timer.stop();
    setErrors({});
    update({ ...s, pageIndex: s.pageIndex - 1 });
  };

  const restartPreview = () => {
    timer.stop();
    timerRef.current = new PageTimer(browserClock);
    const s = freshState();
    stateRef.current = s;
    setState(s);
    setErrors({});
  };

  const previewBar = preview && (
    <div className="preview-bar" role="status">
      <span>Предпросмотр: ответы не сохраняются</span>
      <span className="preview-actions">
        <button type="button" className="btn btn-ghost btn-sm" onClick={restartPreview}>
          Начать заново
        </button>
        {onExitPreview && (
          <button type="button" className="btn btn-secondary btn-sm" onClick={onExitPreview}>
            Закрыть
          </button>
        )}
      </span>
    </div>
  );

  const shell = (body: React.ReactNode) => (
    <div className="run" lang={content.lang}>
      {previewBar}
      <main className="run-main">
        <header className="run-header">
          <h1 className="run-title">{title}</h1>
          {content.description && state.phase === 'running' && state.pageIndex === 0 && (
            <Paragraphs text={content.description} className="run-description" />
          )}
        </header>
        {body}
      </main>
    </div>
  );

  if (already) {
    return shell(
      <section className="run-card run-end">
        <p>{t.already}</p>
      </section>,
    );
  }

  if (state.phase === 'declined') {
    return shell(
      <section className="run-card run-end">
        <Paragraphs text={content.declineMessage} />
      </section>,
    );
  }

  if (state.phase === 'done' || state.phase === 'submitting') {
    const sending = state.phase === 'submitting';
    return shell(
      <section className="run-card run-end" aria-live="polite">
        {sending ? (
          syncStatus === 'closed' ? (
            <p className="text-danger">{t.closed}</p>
          ) : syncStatus === 'retrying' ? (
            <>
              <p>{t.retrying}</p>
              <button type="button" className="btn btn-primary" onClick={() => syncer?.retryNow()}>
                {t.retryNow}
              </button>
            </>
          ) : (
            <p className="muted">{t.sending}</p>
          )
        ) : (
          <>
            <Paragraphs text={content.endMessage} className="end-message" />
            {!preview && (
              <p className="muted small">
                {t.code}: <strong className="mono">{state.code}</strong>
              </p>
            )}
          </>
        )}
      </section>,
    );
  }

  const page = pages[state.pageIndex];
  const canBack = state.pageIndex > 0 && state.pageIndex - 1 >= state.barrier;
  const isLast = state.pageIndex === pages.length - 1;
  const errorCount = Object.keys(errors).length;

  return shell(
    <>
      <div className="run-progress" aria-label={t.pageOf(state.pageIndex + 1, pages.length)}>
        <span className="run-progress-text">{t.pageOf(state.pageIndex + 1, pages.length)}</span>
        {page.timed && page.showTimer && <Stopwatch timer={timer} pageId={page.id} />}
        <div className="progress-track" aria-hidden="true">
          <div className="progress-fill" style={{ width: `${((state.pageIndex + 1) / pages.length) * 100}%` }} />
        </div>
      </div>
      <section className="run-card" key={page.id}>
        {page.blocks.length === 0 && <p className="muted">&nbsp;</p>}
        {page.blocks.map((b) => (
          <BlockView
            key={b.id}
            block={b}
            value={state.answers[b.id]}
            error={errors[b.id]}
            onChange={(v) => setAnswer(b.id, v)}
            t={t}
          />
        ))}
      </section>
      {errorCount > 0 && (
        <p className="form-error" role="alert">
          {t.fixErrors}
        </p>
      )}
      <nav className="run-nav">
        {canBack ? (
          <button type="button" className="btn btn-secondary" onClick={onBack}>
            {t.back}
          </button>
        ) : (
          <span />
        )}
        <button type="button" className="btn btn-primary" onClick={onNext}>
          {isLast ? t.submit : t.next}
        </button>
      </nav>
    </>,
  );
}

function Stopwatch({ timer, pageId }: { timer: PageTimer; pageId: string }) {
  const [ms, setMs] = useState(() => timer.elapsed(pageId));
  useEffect(() => {
    const iv = window.setInterval(() => setMs(timer.elapsed(pageId)), 250);
    return () => window.clearInterval(iv);
  }, [timer, pageId]);
  const total = Math.floor(ms / 1000);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return (
    <span className="stopwatch mono" aria-hidden="true">
      {m}:{String(s).padStart(2, '0')}
    </span>
  );
}
