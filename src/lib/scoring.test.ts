import { describe as suite, expect, it } from 'vitest';
import { buildLongCsv, buildWideCsv, slug } from './csv';
import { describe, gradeAnswer, groupStats, questionStats, summarizeResponse } from './scoring';
import { isChoice, OTHER_ID, type AnswerKeys, type Answers, type FormContent, type ResponseRow, type Timings } from './types';
import { parseFormText } from './importer';

function form(): { content: FormContent; keys: AnswerKeys } {
  const { content } = parseFormText(
    [
      'Consent text.',
      'Response options:',
      '* I agree to participate.',
      '* I do not agree to participate.',
      'СЛЕД СТР',
      'What is your L1?',
      '* Kazakh',
      '* Russian',
      '* Other (please specify)',
      'СЛЕД СТР',
      'Attention! The next page will be timed.',
      'СЛЕД СТР',
      'text for outloud reading mode',
      'Some text, "quoted".',
      'СЛЕД СТР',
      'This section will be timed.',
      'СЛЕД СТР',
      'Q one?',
      'A. right',
      'B. wrong',
      'Q two?',
      'A. wrong',
      'B. right',
      'СЛЕД СТР',
      'Thanks!',
    ].join('\n'),
  );
  const keys: AnswerKeys = {};
  const qs = content.pages[5].blocks.filter(isChoice);
  keys[qs[0].id] = { correct: [qs[0].options[0].id], confirmed: true };
  keys[qs[1].id] = { correct: [qs[1].options[1].id], confirmed: true };
  return { content, keys };
}

function response(content: FormContent, picks: [number, number], readMs: number, ansMs: number, other?: string): ResponseRow {
  const qs = content.pages[5].blocks.filter(isChoice);
  const l1 = content.pages[1].blocks.filter(isChoice)[0];
  const answers: Answers = {
    [qs[0].id]: { choice: [qs[0].options[picks[0]].id] },
    [qs[1].id]: { choice: [qs[1].options[picks[1]].id] },
    [l1.id]: other ? { choice: [OTHER_ID], other } : { choice: [l1.options[0].id] },
  };
  const t = (ms: number) => ({ durationMs: ms, hiddenMs: 0, blurCount: 0, visits: 1, reloads: 0, startedAt: '', endedAt: '' });
  const timings: Timings = { [content.pages[3].id]: t(readMs), [content.pages[5].id]: t(ansMs) };
  return {
    id: crypto.randomUUID(),
    form_id: 'f',
    participant_code: 'P-TEST',
    status: 'completed',
    answers,
    timings,
    meta: {},
    last_page: 5,
    seq: 3,
    created_at: '2026-11-29T10:00:00Z',
    updated_at: '2026-11-29T10:05:00Z',
  };
}

suite('scoring', () => {
  const { content, keys } = form();

  it('grades choice answers against the key', () => {
    const q = content.pages[5].blocks.filter(isChoice)[0];
    expect(gradeAnswer(q, { choice: [q.options[0].id] }, keys)).toBe(true);
    expect(gradeAnswer(q, { choice: [q.options[1].id] }, keys)).toBe(false);
    expect(gradeAnswer(q, undefined, keys)).toBe(false);
    const ungraded = content.pages[1].blocks.filter(isChoice)[0];
    expect(gradeAnswer(ungraded, { choice: [] }, keys)).toBeNull();
  });

  it('summarizes one response', () => {
    const s = summarizeResponse(content, keys, response(content, [0, 1], 3000, 2000));
    expect(s.correct).toBe(2);
    expect(s.graded).toBe(2);
    expect(s.pages[3].timeMs).toBe(3000);
    expect(s.pages[3].kind).toBe('reading');
    expect(s.pages[5].kind).toBe('questions');
  });

  it('describes numbers', () => {
    const d = describe([1, 2, 3, 4])!;
    expect(d.mean).toBe(2.5);
    expect(d.median).toBe(2.5);
    expect(d.min).toBe(1);
    expect(d.max).toBe(4);
    expect(d.sd).toBeCloseTo(1.291, 3);
    expect(describe([])).toBeNull();
  });

  it('computes group and question stats', () => {
    const rs = [response(content, [0, 1], 3000, 2000), response(content, [1, 1], 5000, 4000)];
    const summaries = rs.map((r) => summarizeResponse(content, keys, r));
    const g = groupStats(content, summaries);
    expect(g).toHaveLength(1);
    expect(g[0].group).toBe('Reading aloud');
    expect(g[0].readingMs?.mean).toBe(4000);
    expect(g[0].answeringMs?.mean).toBe(3000);
    expect(g[0].accuracy?.mean).toBe(0.75);
    const qs = questionStats(content, keys, rs);
    const q1 = qs.find((q) => q.block.id === content.pages[5].blocks.filter(isChoice)[0].id)!;
    expect(q1.correctRate).toBe(0.5);
    expect(q1.counts.map((c) => c.count)).toEqual([1, 1]);
  });
});

suite('csv', () => {
  const { content, keys } = form();
  const rs = [response(content, [0, 1], 3456.7, 2000, 'Uzbek, "native"')];

  it('builds a wide CSV with BOM, escaping and seconds', () => {
    const csv = buildWideCsv(content, keys, rs, { delimiter: ',' });
    expect(csv.startsWith('﻿')).toBe(true);
    const [header, row] = csv.slice(1).trim().split('\r\n');
    const cols = header.split(',');
    expect(cols).toContain('p04_text_for_outloud_reading_mode_time_s');
    expect(cols).toContain('p06_q1_correct');
    expect(cols.at(-1)).toBe('total_graded');
    expect(row).toContain('3.46');
    expect(row).toContain('"Other (please specify): Uzbek, ""native"""');
  });

  it('uses ; and decimal comma for Excel (RU)', () => {
    const csv = buildWideCsv(content, keys, rs, { delimiter: ';' });
    expect(csv).toContain(';3,46;');
  });

  it('builds a long CSV with one row per visited page', () => {
    const csv = buildLongCsv(content, keys, rs, { delimiter: ',' });
    const lines = csv.trim().split('\r\n');
    expect(lines).toHaveLength(1 + 2);
  });

  it('slugs Cyrillic labels', () => {
    expect(slug('Чтение вслух')).toBe('chtenie_vsluh');
    expect(slug('Reading aloud')).toBe('reading_aloud');
  });
});
