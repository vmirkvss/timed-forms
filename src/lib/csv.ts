import { answerToText, gradeAnswer, pageKind, summarizeResponse } from './scoring';
import { isQuestion, type AnswerKeys, type FormContent, type ResponseRow } from './types';

export interface CsvOptions {
  /** "," for standard CSV, ";" for Excel with Russian locale. */
  delimiter: ',' | ';';
}

const BOM = '﻿';

function cell(v: unknown, o: CsvOptions): string {
  if (v === null || v === undefined) return '';
  let s: string;
  if (typeof v === 'number') {
    s = Number.isFinite(v) ? String(v) : '';
    if (o.delimiter === ';') s = s.replace('.', ',');
  } else {
    s = String(v);
  }
  if (s.includes(o.delimiter) || /["\n\r]/.test(s) || /^\s|\s$/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';
  return s;
}

function sec(ms: number | null | undefined): number | null {
  if (ms === null || ms === undefined) return null;
  return Math.round(ms / 10) / 100;
}

function toCsv(rows: unknown[][], o: CsvOptions): string {
  return BOM + rows.map((r) => r.map((c) => cell(c, o)).join(o.delimiter)).join('\r\n') + '\r\n';
}

export function slug(s: string): string {
  const map: Record<string, string> = {
    а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm',
    н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'c', ч: 'ch', ш: 'sh', щ: 'sch',
    ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya',
  };
  return (
    s
      .toLowerCase()
      .split('')
      .map((ch) => map[ch] ?? ch)
      .join('')
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 32) || 'x'
  );
}

function pagePrefix(index: number): string {
  return 'p' + String(index + 1).padStart(2, '0');
}

/** One row per participant. */
export function buildWideCsv(content: FormContent, keys: AnswerKeys, responses: ResponseRow[], o: CsvOptions): string {
  const header: string[] = ['response_id', 'participant', 'status', 'started_at', 'updated_at', 'last_page'];
  content.pages.forEach((page, i) => {
    const pre = pagePrefix(i);
    if (page.timed) header.push(`${pre}_${slug(page.label)}_time_s`, `${pre}_hidden_s`, `${pre}_reloads`);
    let q = 0;
    for (const b of page.blocks) {
      if (!isQuestion(b)) continue;
      q += 1;
      header.push(`${pre}_q${q}`);
      if (keys[b.id]?.correct.length) header.push(`${pre}_q${q}_correct`);
    }
    if (page.blocks.some((b) => keys[b.id]?.correct.length)) header.push(`${pre}_score`);
  });
  const groups = Array.from(new Set(content.pages.map((p) => p.group).filter(Boolean)));
  for (const g of groups) header.push(`${slug(g)}_reading_s`, `${slug(g)}_answering_s`, `${slug(g)}_score`);
  header.push('total_score', 'total_graded');

  const rows: unknown[][] = [header];
  for (const r of responses) {
    const s = summarizeResponse(content, keys, r);
    const row: unknown[] = [r.id, r.participant_code, r.status, r.created_at, r.updated_at, r.last_page + 1];
    content.pages.forEach((page, i) => {
      const pr = s.pages[i];
      if (page.timed) row.push(sec(pr.timeMs), sec(pr.hiddenMs), pr.timeMs === null ? null : pr.reloads);
      for (const b of page.blocks) {
        if (!isQuestion(b)) continue;
        row.push(answerToText(b, r.answers?.[b.id]));
        if (keys[b.id]?.correct.length) {
          const g = gradeAnswer(b, r.answers?.[b.id], keys);
          row.push(r.answers?.[b.id] ? (g ? 1 : 0) : null);
        }
      }
      if (page.blocks.some((b) => keys[b.id]?.correct.length)) row.push(pr.visits > 0 ? pr.correct : null);
    });
    for (const g of groups) {
      const ps = s.pages.filter((p) => p.page.group === g);
      const reading = ps.filter((p) => p.kind === 'reading' && p.timeMs !== null);
      const answering = ps.filter((p) => p.kind === 'questions' && p.page.timed && p.timeMs !== null);
      row.push(
        reading.length ? sec(reading.reduce((x, p) => x + (p.timeMs ?? 0), 0)) : null,
        answering.length ? sec(answering.reduce((x, p) => x + (p.timeMs ?? 0), 0)) : null,
        ps.some((p) => p.visits > 0 && p.graded > 0) ? ps.reduce((x, p) => x + p.correct, 0) : null,
      );
    }
    row.push(s.correct, s.graded);
    rows.push(row);
  }
  return toCsv(rows, o);
}

/** One row per participant x page. */
export function buildLongCsv(content: FormContent, keys: AnswerKeys, responses: ResponseRow[], o: CsvOptions): string {
  const rows: unknown[][] = [
    ['response_id', 'participant', 'status', 'page_no', 'page_label', 'group', 'kind', 'timed', 'time_s', 'hidden_s', 'visits', 'reloads', 'correct', 'graded'],
  ];
  for (const r of responses) {
    const s = summarizeResponse(content, keys, r);
    for (const pr of s.pages) {
      if (pr.visits === 0 && !r.timings?.[pr.page.id]) continue;
      rows.push([
        r.id,
        r.participant_code,
        r.status,
        pr.index + 1,
        pr.page.label,
        pr.page.group,
        pageKind(pr.page),
        pr.page.timed ? 1 : 0,
        sec(pr.timeMs),
        sec(pr.hiddenMs),
        pr.visits,
        pr.reloads,
        pr.graded ? pr.correct : null,
        pr.graded || null,
      ]);
    }
  }
  return toCsv(rows, o);
}

export function downloadText(filename: string, text: string): void {
  const blob = new Blob([text], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
