import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { countResponses, getForm, saveForm, setPublished } from './api';
import { newBlock, newPage } from '../lib/defaults';
import { shortId } from '../lib/ids';
import { appUrl } from '../lib/config';
import {
  isChoice,
  type AnswerKeys,
  type Block,
  type BlockType,
  type ChoiceBlock,
  type FormContent,
  type Page,
} from '../lib/types';
import { move, useReorder } from './reorder';
import { copyText, ErrorBox, Toggle, useConfirm } from './ui';
import { navigate } from '../router';
import { ShareDialog } from './ShareDialog';

type SaveState = 'saved' | 'dirty' | 'saving' | 'error';

interface Draft {
  title: string;
  content: FormContent;
  keys: AnswerKeys;
}

const BLOCK_NAMES: Record<BlockType, string> = {
  heading: 'Heading',
  text: 'Text',
  single: 'Single choice',
  multi: 'Multiple choice',
  short: 'Short answer',
  long: 'Long answer',
};

export function Builder({ formId }: { formId: string }) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [published, setPub] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [saveState, setSaveState] = useState<SaveState>('saved');
  const [saveError, setSaveError] = useState('');
  const [sel, setSel] = useState<string>('settings');
  const [responses, setResponses] = useState(0);
  const [copied, setCopied] = useState(false);
  const [pubBusy, setPubBusy] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [confirm, confirmDialog] = useConfirm();

  const draftRef = useRef<Draft | null>(null);
  const savingRef = useRef(false);
  const pendingRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const load = useCallback(() => {
    setLoadError('');
    getForm(formId)
      .then(({ form, keys }) => {
        const d = { title: form.title, content: form.content, keys };
        draftRef.current = d;
        setDraft(d);
        setPub(form.published);
        setSel(form.content.pages[0]?.id ?? 'settings');
      })
      .catch((e: Error) => setLoadError(e.message));
    countResponses(formId)
      .then(setResponses)
      .catch(() => undefined);
  }, [formId]);

  useEffect(load, [load]);

  const flush = useCallback(async (): Promise<boolean> => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (savingRef.current) {
      pendingRef.current = true;
      return false;
    }
    const d = draftRef.current;
    if (!d) return true;
    savingRef.current = true;
    pendingRef.current = false;
    setSaveState('saving');
    try {
      await saveForm(formId, d.title.trim() || 'Untitled', d.content, d.keys);
      savingRef.current = false;
      if (pendingRef.current || draftRef.current !== d) {
        return flush();
      }
      setSaveState('saved');
      setSaveError('');
      return true;
    } catch (e) {
      savingRef.current = false;
      setSaveState('error');
      setSaveError((e as Error).message);
      return false;
    }
  }, [formId]);

  /** Wait for any in-flight save, then save the latest draft. */
  const saveNow = useCallback(async (): Promise<boolean> => {
    while (savingRef.current) await new Promise((r) => setTimeout(r, 80));
    return flush();
  }, [flush]);

  const change = useCallback(
    (fn: (d: Draft) => Draft) => {
      const cur = draftRef.current;
      if (!cur) return;
      const next = fn(cur);
      draftRef.current = next;
      setDraft(next);
      setSaveState('dirty');
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => void flush(), 700);
    },
    [flush],
  );

  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (saveState !== 'saved') {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [saveState]);

  // Save pending edits when leaving the builder inside the app.
  useEffect(
    () => () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        void flush();
      }
    },
    [flush],
  );

  if (loadError) {
    return (
      <main className="container">
        <ErrorBox message={loadError} onRetry={load} />
      </main>
    );
  }
  if (!draft) return <div className="page-loading" aria-busy="true" />;

  const { content, keys } = draft;
  const pages = content.pages;

  const setContent = (fn: (c: FormContent) => FormContent) => change((d) => ({ ...d, content: fn(d.content) }));
  const setPages = (fn: (p: Page[]) => Page[]) => setContent((c) => ({ ...c, pages: fn(c.pages) }));
  const updatePage = (id: string, patch: Partial<Page>) =>
    setPages((ps) => ps.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  const setKeys = (fn: (k: AnswerKeys) => AnswerKeys) => change((d) => ({ ...d, keys: fn(d.keys) }));

  const addPage = () => {
    const p = newPage(pages.length + 1);
    const idx = Math.max(0, pages.findIndex((x) => x.id === sel));
    setPages((ps) => {
      const next = ps.slice();
      next.splice(sel === 'settings' ? ps.length : idx + 1, 0, p);
      return next;
    });
    setSel(p.id);
  };

  const removePage = (page: Page) => {
    if (pages.length <= 1) return;
    const idx = pages.findIndex((p) => p.id === page.id);
    const doRemove = () => {
      setPages((ps) => ps.filter((p) => p.id !== page.id));
      setKeys((k) => {
        const next = { ...k };
        for (const b of page.blocks) delete next[b.id];
        return next;
      });
      setSel(pages[idx - 1]?.id ?? pages[idx + 1]?.id ?? 'settings');
    };
    if (page.blocks.length === 0) doRemove();
    else
      confirm({
        title: 'Delete page?',
        text: `Page “${page.label}” and all its blocks will be deleted.`,
        action: 'Delete',
        danger: true,
        run: doRemove,
      });
  };

  const duplicatePage = (page: Page) => {
    const blocks = page.blocks.map(cloneBlock);
    const copy: Page = { ...page, id: shortId(), label: `${page.label} (copy)`, blocks };
    setPages((ps) => {
      const i = ps.findIndex((p) => p.id === page.id);
      const next = ps.slice();
      next.splice(i + 1, 0, copy);
      return next;
    });
    setSel(copy.id);
  };

  const togglePublished = async () => {
    setPubBusy(true);
    const ok = await saveNow();
    if (!ok) {
      setPubBusy(false);
      return;
    }
    try {
      await setPublished(formId, !published);
      setPub(!published);
    } catch (e) {
      setSaveError((e as Error).message);
      setSaveState('error');
    } finally {
      setPubBusy(false);
    }
  };

  const link = appUrl(`/f/${formId}`);
  const unconfirmed = Object.entries(keys).filter(
    ([id, k]) => !k.confirmed && k.correct.length > 0 && pages.some((p) => p.blocks.some((b) => b.id === id)),
  ).length;
  const selPage = pages.find((p) => p.id === sel);
  const groups = Array.from(new Set(pages.map((p) => p.group).filter(Boolean)));

  return (
    <div className="builder">
      <div className="builder-bar">
        <a className="btn btn-ghost btn-sm" href="#/">
          ← Forms
        </a>
        <input
          className="title-input"
          aria-label="Form title"
          value={draft.title}
          maxLength={300}
          onChange={(e) => change((d) => ({ ...d, title: e.target.value }))}
        />
        <SaveIndicator state={saveState} onRetry={() => void flush()} />
        <div className="builder-bar-actions">
          <button type="button" className="btn btn-secondary btn-sm" onClick={async () => {
            if (await saveNow()) navigate(`/forms/${formId}/preview`);
          }}>
            Preview
          </button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setShareOpen(true)}>
            Share
          </button>
          <a className="btn btn-secondary btn-sm" href={`#/forms/${formId}/responses`}>
            Responses{responses > 0 ? ` · ${responses}` : ''}
          </a>
          <button
            type="button"
            className={'btn btn-sm ' + (published ? 'btn-secondary' : 'btn-primary')}
            disabled={pubBusy}
            onClick={togglePublished}
          >
            {published ? 'Stop accepting responses' : 'Publish'}
          </button>
        </div>
      </div>

      {saveState === 'error' && saveError && (
        <div className="banner banner-danger">Could not save: {saveError}</div>
      )}
      {published && (
        <div className="banner banner-info">
          <span>Participant link:</span>
          <code className="link-code">{link}</code>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={async () => {
              setCopied(await copyText(link));
              setTimeout(() => setCopied(false), 1600);
            }}
          >
            {copied ? 'Copied' : 'Copy'}
          </button>
        </div>
      )}
      {responses > 0 && (
        <div className="banner banner-warn">
          This form already has responses ({responses}). Deleting pages, questions or options will change their statistics.
        </div>
      )}
      {unconfirmed > 0 && (
        <div className="banner banner-warn">
          Answer keys are not confirmed for {unconfirmed} {unconfirmed === 1 ? 'question' : 'questions'}. Check them
          and turn on “Key confirmed”.
        </div>
      )}

      <div className="builder-body">
        <PageList
          pages={pages}
          sel={sel}
          onSelect={setSel}
          onAdd={addPage}
          onMove={(from, to) => setPages((ps) => move(ps, from, to))}
        />

        <section className="builder-main">
          {sel === 'settings' || !selPage ? (
            <FormSettings content={content} onChange={(patch) => setContent((c) => ({ ...c, ...patch }))} />
          ) : (
            <PageEditor
              key={selPage.id}
              page={selPage}
              index={pages.indexOf(selPage)}
              total={pages.length}
              groups={groups}
              keys={keys}
              onPatch={(patch) => updatePage(selPage.id, patch)}
              onKeys={setKeys}
              onMove={(dir) => {
                const i = pages.indexOf(selPage);
                setPages((ps) => move(ps, i, i + dir));
              }}
              onDuplicate={() => duplicatePage(selPage)}
              onRemove={() => removePage(selPage)}
            />
          )}
        </section>
      </div>
      {confirmDialog}
      <ShareDialog open={shareOpen} onClose={() => setShareOpen(false)} formId={formId} title={draft.title} />
    </div>
  );
}

function SaveIndicator({ state, onRetry }: { state: SaveState; onRetry: () => void }) {
  if (state === 'error')
    return (
      <button type="button" className="save-state is-error" onClick={onRetry}>
        Not saved · retry
      </button>
    );
  return (
    <span className={'save-state' + (state === 'saved' ? ' is-saved' : '')} aria-live="polite">
      {state === 'saved' ? 'Saved' : 'Saving…'}
    </span>
  );
}

function PageList({
  pages,
  sel,
  onSelect,
  onAdd,
  onMove,
}: {
  pages: Page[];
  sel: string;
  onSelect: (id: string) => void;
  onAdd: () => void;
  onMove: (from: number, to: number) => void;
}) {
  const dnd = useReorder(onMove);
  return (
    <nav className="page-list" aria-label="Pages">
      <button
        type="button"
        className={'page-item page-item-settings' + (sel === 'settings' ? ' is-active' : '')}
        onClick={() => onSelect('settings')}
      >
        Form settings
      </button>
      <div className="page-list-label muted small">Pages</div>
      <ol className="page-items">
        {pages.map((p, i) => (
          <li key={p.id} {...dnd.item(i)} className="page-li">
            <span className="drag-handle" {...dnd.handle(i)} title="Drag to reorder" aria-hidden="true" />
            <button
              type="button"
              className={'page-item' + (sel === p.id ? ' is-active' : '')}
              onClick={() => onSelect(p.id)}
              aria-current={sel === p.id ? 'true' : undefined}
            >
              <span className="page-num">{i + 1}</span>
              <span className="page-item-text">
                <span className="page-item-label">{p.label || `Page ${i + 1}`}</span>
                {(p.timed || p.group) && (
                  <span className="page-item-tags">
                    {p.timed && <span className="tag tag-accent">timer</span>}
                    {p.group && <span className="tag">{p.group}</span>}
                  </span>
                )}
              </span>
            </button>
          </li>
        ))}
      </ol>
      <button type="button" className="btn btn-secondary btn-sm btn-block" onClick={onAdd}>
        Add page
      </button>
    </nav>
  );
}

function FormSettings({ content, onChange }: { content: FormContent; onChange: (p: Partial<FormContent>) => void }) {
  return (
    <div className="panel stack-lg">
      <h2 className="h2">Form settings</h2>
      <label className="field">
        <span className="field-label">Description</span>
        <span className="field-hint">Shown to participants above the first page. Can be left empty.</span>
        <AutoTextarea value={content.description} onChange={(v) => onChange({ description: v })} minRows={2} />
      </label>
      <div className="field">
        <span className="field-label">Language of buttons and hints for participants</span>
        <div className="segmented" role="radiogroup">
          {(['en', 'ru'] as const).map((l) => (
            <label key={l} className={'segment' + (content.lang === l ? ' is-on' : '')}>
              <input type="radio" name="lang" checked={content.lang === l} onChange={() => onChange({ lang: l })} />
              {l === 'en' ? 'English' : 'Russian'}
            </label>
          ))}
        </div>
      </div>
      <label className="field">
        <span className="field-label">Message after submission</span>
        <AutoTextarea value={content.endMessage} onChange={(v) => onChange({ endMessage: v })} minRows={2} />
      </label>
      <label className="field">
        <span className="field-label">Message when someone declines</span>
        <span className="field-hint">
          Shown when a participant picks an option marked “Ends form”. Their answers are not stored; only the fact
          of declining is counted.
        </span>
        <AutoTextarea value={content.declineMessage} onChange={(v) => onChange({ declineMessage: v })} minRows={2} />
      </label>
      <Toggle
        checked={content.allowMultiple}
        onChange={(v) => onChange({ allowMultiple: v })}
        label="Allow filling in the form again on the same device"
        hint="By default, after submitting, the form shows “You have already completed this form” on that device."
      />
    </div>
  );
}

function PageEditor({
  page,
  index,
  total,
  groups,
  keys,
  onPatch,
  onKeys,
  onMove,
  onDuplicate,
  onRemove,
}: {
  page: Page;
  index: number;
  total: number;
  groups: string[];
  keys: AnswerKeys;
  onPatch: (p: Partial<Page>) => void;
  onKeys: (fn: (k: AnswerKeys) => AnswerKeys) => void;
  onMove: (dir: -1 | 1) => void;
  onDuplicate: () => void;
  onRemove: () => void;
}) {
  const blocks = page.blocks;
  const setBlocks = (next: Block[]) => onPatch({ blocks: next });
  const updateBlock = (id: string, b: Block) => setBlocks(blocks.map((x) => (x.id === id ? b : x)));
  const dnd = useReorder((from, to) => setBlocks(move(blocks, from, to)));
  const [focusId, setFocusId] = useState<string | null>(null);

  const addBlock = (type: BlockType) => {
    const b = newBlock(type);
    setBlocks([...blocks, b]);
    setFocusId(b.id);
  };

  const removeBlock = (b: Block) => {
    setBlocks(blocks.filter((x) => x.id !== b.id));
    onKeys((k) => {
      if (!k[b.id]) return k;
      const next = { ...k };
      delete next[b.id];
      return next;
    });
  };

  return (
    <div className="stack-lg">
      <div className="panel">
        <div className="panel-head">
          <h2 className="h2">Page {index + 1}</h2>
          <div className="row gap-4">
            <button type="button" className="btn btn-ghost btn-sm" disabled={index === 0} onClick={() => onMove(-1)} aria-label="Move page up">
              Up
            </button>
            <button type="button" className="btn btn-ghost btn-sm" disabled={index === total - 1} onClick={() => onMove(1)} aria-label="Move page down">
              Down
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={onDuplicate}>
              Duplicate
            </button>
            <button type="button" className="btn btn-ghost btn-sm text-danger" disabled={total <= 1} onClick={onRemove}>
              Delete
            </button>
          </div>
        </div>
        <div className="grid-2">
          <label className="field">
            <span className="field-label">Page label</span>
            <span className="field-hint">Only you see it: in statistics and in the CSV.</span>
            <input className="input" value={page.label} maxLength={80} onChange={(e) => onPatch({ label: e.target.value })} />
          </label>
          <label className="field">
            <span className="field-label">Group</span>
            <span className="field-hint">For example, “Reading aloud”. Groups are compared in statistics.</span>
            <input
              className="input"
              value={page.group}
              maxLength={60}
              list="group-options"
              onChange={(e) => onPatch({ group: e.target.value })}
            />
            <datalist id="group-options">
              {groups.map((g) => (
                <option key={g} value={g} />
              ))}
            </datalist>
          </label>
        </div>
        <div className="toggles">
          <Toggle
            checked={page.timed}
            onChange={(v) => onPatch({ timed: v, noReturn: v ? true : page.noReturn, showTimer: v ? page.showTimer : false })}
            label="Time this page"
            hint="The stopwatch starts when the page appears on screen and stops when the participant presses “Next”."
          />
          <Toggle
            checked={page.showTimer}
            disabled={!page.timed}
            onChange={(v) => onPatch({ showTimer: v })}
            label="Show the stopwatch to the participant"
            hint="Usually off: a visible timer rushes participants."
          />
          <Toggle
            checked={page.noReturn}
            onChange={(v) => onPatch({ noReturn: v })}
            label="No coming back to this page after moving on"
            hint="Keeps participants from going back to the text from the questions page."
          />
        </div>
      </div>

      {blocks.length === 0 && <p className="muted center">This page has no blocks yet.</p>}

      <ol className="blocks">
        {blocks.map((b, i) => (
          <li key={b.id} className="block-card" {...dnd.item(i)}>
            <div className="block-head">
              <span className="drag-handle" {...dnd.handle(i)} title="Drag to reorder" aria-hidden="true" />
              <span className="block-type">{BLOCK_NAMES[b.type]}</span>
              {(b.type === 'single' || b.type === 'multi') && (
                <select
                  className="select select-sm"
                  aria-label="Question type"
                  value={b.type}
                  onChange={(e) => {
                    const type = e.target.value as 'single' | 'multi';
                    updateBlock(b.id, { ...b, type });
                    if (type === 'single')
                      onKeys((k) => (k[b.id]?.correct.length > 1 ? { ...k, [b.id]: { ...k[b.id], correct: k[b.id].correct.slice(0, 1) } } : k));
                  }}
                >
                  <option value="single">Single choice</option>
                  <option value="multi">Multiple choice</option>
                </select>
              )}
              {(b.type === 'short' || b.type === 'long') && (
                <select
                  className="select select-sm"
                  aria-label="Question type"
                  value={b.type}
                  onChange={(e) => updateBlock(b.id, { ...b, type: e.target.value as 'short' | 'long' })}
                >
                  <option value="short">Short answer</option>
                  <option value="long">Long answer</option>
                </select>
              )}
              <span className="grow" />
              <button type="button" className="icon-btn" disabled={i === 0} onClick={() => setBlocks(move(blocks, i, i - 1))} aria-label="Move block up" title="Up">
                ↑
              </button>
              <button type="button" className="icon-btn" disabled={i === blocks.length - 1} onClick={() => setBlocks(move(blocks, i, i + 1))} aria-label="Move block down" title="Down">
                ↓
              </button>
              <button
                type="button"
                className="icon-btn"
                aria-label="Duplicate block"
                title="Duplicate"
                onClick={() => {
                  const copy = cloneBlock(b);
                  const next = blocks.slice();
                  next.splice(i + 1, 0, copy);
                  setBlocks(next);
                }}
              >
                ⧉
              </button>
              <button type="button" className="icon-btn icon-danger" aria-label="Delete block" title="Delete" onClick={() => removeBlock(b)}>
                ×
              </button>
            </div>
            <BlockEditor block={b} autoFocus={focusId === b.id} keys={keys} onChange={(nb) => updateBlock(b.id, nb)} onKeys={onKeys} />
          </li>
        ))}
      </ol>

      <div className="add-blocks" aria-label="Add block">
        <span className="muted small">Add:</span>
        {(Object.keys(BLOCK_NAMES) as BlockType[]).map((t) => (
          <button key={t} type="button" className="btn btn-secondary btn-sm" onClick={() => addBlock(t)}>
            {BLOCK_NAMES[t]}
          </button>
        ))}
      </div>
    </div>
  );
}

function BlockEditor({
  block,
  autoFocus,
  keys,
  onChange,
  onKeys,
}: {
  block: Block;
  autoFocus: boolean;
  keys: AnswerKeys;
  onChange: (b: Block) => void;
  onKeys: (fn: (k: AnswerKeys) => AnswerKeys) => void;
}) {
  switch (block.type) {
    case 'heading':
      return (
        <input
          className="input input-heading"
          aria-label="Heading text"
          autoFocus={autoFocus}
          value={block.text}
          onChange={(e) => onChange({ ...block, text: e.target.value })}
        />
      );
    case 'text':
      return (
        <AutoTextarea
          ariaLabel="Text"
          autoFocus={autoFocus}
          value={block.text}
          placeholder="Text for participants. An empty line separates paragraphs."
          minRows={3}
          className="reading-edit"
          onChange={(v) => onChange({ ...block, text: v })}
        />
      );
    case 'short':
    case 'long':
      return (
        <div className="stack">
          <input
            className="input"
            aria-label="Question"
            placeholder="Question"
            autoFocus={autoFocus}
            value={block.title}
            onChange={(e) => onChange({ ...block, title: e.target.value })}
          />
          <Toggle checked={block.required} onChange={(v) => onChange({ ...block, required: v })} label="Required" />
        </div>
      );
    case 'single':
    case 'multi':
      return <ChoiceEditor block={block} autoFocus={autoFocus} keys={keys} onChange={onChange} onKeys={onKeys} />;
  }
}

function ChoiceEditor({
  block,
  autoFocus,
  keys,
  onChange,
  onKeys,
}: {
  block: ChoiceBlock;
  autoFocus: boolean;
  keys: AnswerKeys;
  onChange: (b: Block) => void;
  onKeys: (fn: (k: AnswerKeys) => AnswerKeys) => void;
}) {
  const key = keys[block.id];
  const correct = key?.correct ?? [];
  const multi = block.type === 'multi';
  const [newOptFocus, setNewOptFocus] = useState<string | null>(null);

  const toggleCorrect = (optId: string) => {
    onKeys((k) => {
      const cur = k[block.id]?.correct ?? [];
      let next: string[];
      if (multi) next = cur.includes(optId) ? cur.filter((x) => x !== optId) : [...cur, optId];
      else next = cur.includes(optId) ? [] : [optId];
      const out = { ...k };
      if (next.length === 0) delete out[block.id];
      else out[block.id] = { correct: next, confirmed: true };
      return out;
    });
  };

  return (
    <div className="stack">
      <input
        className="input"
        aria-label="Question"
        placeholder="Question"
        autoFocus={autoFocus}
        value={block.title}
        onChange={(e) => onChange({ ...block, title: e.target.value })}
      />
      <div className="options">
        <div className="options-head muted small">
          <span>Options</span>
          <span>Correct</span>
        </div>
        {block.options.map((o, i) => (
          <div key={o.id} className="option-row">
            <span className={'option-mark' + (multi ? ' is-square' : '')} aria-hidden="true" />
            <input
              className="input input-sm"
              aria-label={`Option ${i + 1}`}
              value={o.label}
              autoFocus={newOptFocus === o.id}
              onChange={(e) =>
                onChange({ ...block, options: block.options.map((x) => (x.id === o.id ? { ...x, label: e.target.value } : x)) })
              }
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  const n = { id: shortId(), label: '' };
                  const opts = block.options.slice();
                  opts.splice(i + 1, 0, n);
                  onChange({ ...block, options: opts });
                  setNewOptFocus(n.id);
                }
              }}
            />
            {!multi && (
              <label className="mini-check" title="If a participant picks this option, the form ends">
                <input
                  type="checkbox"
                  checked={!!o.endsForm}
                  onChange={(e) =>
                    onChange({
                      ...block,
                      options: block.options.map((x) => (x.id === o.id ? { ...x, endsForm: e.target.checked || undefined } : x)),
                    })
                  }
                />
                <span>Ends form</span>
              </label>
            )}
            <label className="mini-check mini-check-key" title="Correct answer">
              <input type={multi ? 'checkbox' : 'checkbox'} checked={correct.includes(o.id)} onChange={() => toggleCorrect(o.id)} />
              <span className="sr-only">Correct</span>
            </label>
            <button
              type="button"
              className="icon-btn icon-danger"
              aria-label={`Delete option ${i + 1}`}
              disabled={block.options.length <= 1}
              onClick={() => {
                onChange({ ...block, options: block.options.filter((x) => x.id !== o.id) });
                if (correct.includes(o.id))
                  onKeys((k) => {
                    const out = { ...k };
                    const rest = correct.filter((x) => x !== o.id);
                    if (rest.length) out[block.id] = { ...out[block.id], correct: rest };
                    else delete out[block.id];
                    return out;
                  });
              }}
            >
              ×
            </button>
          </div>
        ))}
        {block.other && (
          <div className="option-row">
            <span className={'option-mark' + (multi ? ' is-square' : '')} aria-hidden="true" />
            <input
              className="input input-sm"
              aria-label="Label of the “Other” option"
              value={block.otherLabel ?? 'Other'}
              onChange={(e) => onChange({ ...block, otherLabel: e.target.value })}
            />
            <span className="muted small">+ answer field</span>
            <button type="button" className="icon-btn icon-danger" aria-label="Remove the “Other” option" onClick={() => onChange({ ...block, other: false })}>
              ×
            </button>
          </div>
        )}
        <div className="row gap-8">
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => {
              const n = { id: shortId(), label: `Option ${block.options.length + 1}` };
              onChange({ ...block, options: [...block.options, n] });
              setNewOptFocus(n.id);
            }}
          >
            Add option
          </button>
          {!block.other && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => onChange({ ...block, other: true, otherLabel: block.otherLabel ?? 'Other (please specify)' })}>
              Add “Other”
            </button>
          )}
        </div>
      </div>
      <div className="row gap-16 wrap">
        <Toggle checked={block.required} onChange={(v) => onChange({ ...block, required: v })} label="Required" />
        {key && key.correct.length > 0 && (
          <Toggle
            checked={key.confirmed}
            onChange={(v) => onKeys((k) => ({ ...k, [block.id]: { ...k[block.id], confirmed: v } }))}
            label="Key confirmed"
            hint={key.confirmed ? undefined : 'The correct answer was set automatically; please check it.'}
          />
        )}
      </div>
    </div>
  );
}

function AutoTextarea({
  value,
  onChange,
  minRows = 3,
  placeholder,
  className = '',
  ariaLabel,
  autoFocus,
}: {
  value: string;
  onChange: (v: string) => void;
  minRows?: number;
  placeholder?: string;
  className?: string;
  ariaLabel?: string;
  autoFocus?: boolean;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight + 2}px`;
  }, [value]);
  return (
    <textarea
      ref={ref}
      className={'input textarea ' + className}
      rows={minRows}
      value={value}
      placeholder={placeholder}
      aria-label={ariaLabel}
      autoFocus={autoFocus}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}

function cloneBlock(b: Block): Block {
  const copy = JSON.parse(JSON.stringify(b)) as Block;
  copy.id = shortId();
  if (isChoice(copy)) copy.options = copy.options.map((o) => ({ ...o, id: shortId() }));
  return copy;
}
