import {
  isChoice,
  isQuestion,
  OTHER_ID,
  type AnswerKeys,
  type AnswerValue,
  type Block,
  type FormContent,
  type Page,
  type QuestionBlock,
  type ResponseRow,
} from './types';

export type PageKind = 'questions' | 'reading' | 'info';

export function pageKind(page: Page): PageKind {
  if (page.blocks.some(isQuestion)) return 'questions';
  if (page.timed) return 'reading';
  return 'info';
}

/** true / false when the question has a key, null when it is not graded. */
export function gradeAnswer(block: Block, answer: AnswerValue | undefined, keys: AnswerKeys): boolean | null {
  if (!isChoice(block)) return null;
  const key = keys[block.id];
  if (!key || key.correct.length === 0) return null;
  const chosen = new Set(answer?.choice ?? []);
  if (chosen.size !== key.correct.length) return false;
  return key.correct.every((id) => chosen.has(id));
}

export function answerToText(block: QuestionBlock, answer: AnswerValue | undefined): string {
  if (!answer) return '';
  if (!isChoice(block)) return answer.text ?? '';
  const labels = (answer.choice ?? []).map((id) => {
    if (id === OTHER_ID) return `${block.otherLabel ?? 'Other'}: ${answer.other ?? ''}`.trim();
    return block.options.find((o) => o.id === id)?.label ?? '(удалённый вариант)';
  });
  return labels.join('; ');
}

export interface PageResult {
  page: Page;
  index: number;
  kind: PageKind;
  timeMs: number | null;
  hiddenMs: number | null;
  reloads: number;
  visits: number;
  correct: number;
  graded: number;
}

export interface ResponseSummary {
  response: ResponseRow;
  pages: PageResult[];
  correct: number;
  graded: number;
}

export function summarizeResponse(content: FormContent, keys: AnswerKeys, r: ResponseRow): ResponseSummary {
  let correct = 0;
  let graded = 0;
  const pages = content.pages.map((page, index) => {
    const t = r.timings?.[page.id];
    let pc = 0;
    let pg = 0;
    for (const b of page.blocks) {
      const g = gradeAnswer(b, r.answers?.[b.id], keys);
      if (g === null) continue;
      pg += 1;
      if (g) pc += 1;
    }
    correct += pc;
    graded += pg;
    return {
      page,
      index,
      kind: pageKind(page),
      timeMs: page.timed && t ? t.durationMs : null,
      hiddenMs: page.timed && t ? t.hiddenMs : null,
      reloads: t?.reloads ?? 0,
      visits: t?.visits ?? 0,
      correct: pc,
      graded: pg,
    };
  });
  return { response: r, pages, correct, graded };
}

export interface Describe {
  n: number;
  mean: number;
  median: number;
  sd: number;
  min: number;
  max: number;
}

export function describe(values: number[]): Describe | null {
  const v = values.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  const n = v.length;
  if (n === 0) return null;
  const mean = v.reduce((s, x) => s + x, 0) / n;
  const median = n % 2 ? v[(n - 1) / 2] : (v[n / 2 - 1] + v[n / 2]) / 2;
  const sd = n > 1 ? Math.sqrt(v.reduce((s, x) => s + (x - mean) ** 2, 0) / (n - 1)) : 0;
  return { n, mean, median, sd, min: v[0], max: v[n - 1] };
}

export interface GroupStats {
  group: string;
  readingMs: Describe | null;
  answeringMs: Describe | null;
  accuracy: Describe | null;
}

/** Compares groups: reading time, answering time and share of correct answers per participant. */
export function groupStats(content: FormContent, summaries: ResponseSummary[]): GroupStats[] {
  const groups = Array.from(new Set(content.pages.map((p) => p.group).filter(Boolean)));
  return groups.map((group) => {
    const reading: number[] = [];
    const answering: number[] = [];
    const accuracy: number[] = [];
    for (const s of summaries) {
      const ps = s.pages.filter((p) => p.page.group === group);
      const rt = ps.filter((p) => p.kind === 'reading' && p.timeMs !== null);
      const at = ps.filter((p) => p.kind === 'questions' && p.page.timed && p.timeMs !== null);
      if (rt.length) reading.push(rt.reduce((x, p) => x + (p.timeMs ?? 0), 0));
      if (at.length) answering.push(at.reduce((x, p) => x + (p.timeMs ?? 0), 0));
      const graded = ps.reduce((x, p) => x + p.graded, 0);
      if (graded > 0 && ps.some((p) => p.visits > 0)) {
        accuracy.push(ps.reduce((x, p) => x + p.correct, 0) / graded);
      }
    }
    return { group, readingMs: describe(reading), answeringMs: describe(answering), accuracy: describe(accuracy) };
  });
}

export interface QuestionStats {
  block: QuestionBlock;
  page: Page;
  pageIndex: number;
  answered: number;
  correctRate: number | null;
  counts: Array<{ id: string; label: string; count: number; correct: boolean }>;
}

export function questionStats(content: FormContent, keys: AnswerKeys, responses: ResponseRow[]): QuestionStats[] {
  const out: QuestionStats[] = [];
  content.pages.forEach((page, pageIndex) => {
    for (const block of page.blocks) {
      if (!isQuestion(block)) continue;
      const answers = responses.map((r) => r.answers?.[block.id]).filter((a): a is AnswerValue => !!a);
      const answered = answers.filter((a) => (a.choice?.length ?? 0) > 0 || (a.text ?? '').trim() !== '').length;
      let correctRate: number | null = null;
      const counts: QuestionStats['counts'] = [];
      if (isChoice(block)) {
        const key = keys[block.id];
        const opts = [...block.options.map((o) => ({ id: o.id, label: o.label }))];
        if (block.other) opts.push({ id: OTHER_ID, label: block.otherLabel ?? 'Other' });
        for (const o of opts) {
          counts.push({
            id: o.id,
            label: o.label,
            count: answers.filter((a) => a.choice?.includes(o.id)).length,
            correct: !!key?.correct.includes(o.id),
          });
        }
        if (key && key.correct.length && answered > 0) {
          const right = answers.filter((a) => gradeAnswer(block, a, keys) === true).length;
          correctRate = right / answered;
        }
      }
      out.push({ block, page, pageIndex, answered, correctRate, counts });
    }
  });
  return out;
}

export function formatSeconds(ms: number | null | undefined, digits = 1): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) return '—';
  const s = ms / 1000;
  if (s < 60) return `${s.toFixed(digits)} с`;
  const m = Math.floor(s / 60);
  const rest = s - m * 60;
  return `${m} мин ${rest.toFixed(0).padStart(2, '0')} с`;
}

export function formatPercent(x: number | null | undefined): string {
  if (x === null || x === undefined || !Number.isFinite(x)) return '—';
  return `${Math.round(x * 100)}%`;
}
