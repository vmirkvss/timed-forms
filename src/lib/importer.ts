import { shortId } from './ids';
import { defaultContent } from './defaults';
import type { Block, ChoiceBlock, FormContent, Option, Page } from './types';

/**
 * Turns plain text into a draft form.
 *
 * Format (the same one used in the research Google Doc):
 *  - Everything before a line "ОТСЮДА НАЧИНАТЬ" is ignored (if the line exists).
 *  - A line "СЛЕД СТР" (or "---") starts a new page.
 *  - Lines starting with "*", "-", "•" or "A." / "B)" are answer options of the line above.
 *  - A line "Open-ended question." under a question makes it a free-text question.
 *  - A short first line in lower case ("text for outloud reading mode", "questions:")
 *    is a service label: it is not shown to participants.
 *  - A page containing "will be timed" makes the NEXT page timed.
 *  - A short last page without questions becomes the closing message.
 */

const START_RE = /^\s*ОТСЮДА\s+НАЧИНАТЬ\s*$/im;
const BREAK_RE = /^\s*(?:СЛЕД\.?\s*СТР\.?|-{3,})\s*$/im;
const OPTION_RE = /^\s*(?:[*\-•●▪◦○]|[A-Ha-h][.)])\s+(.*)$/;
const OPEN_RE = /^\s*(?:open[- ]ended question|открытый вопрос)\.?\s*$/i;
const TIMED_HINT_RE = /will be timed|будет засека|с таймером/i;
const DECLINE_RE = /\b(?:do not|don't|dont) agree\b|не\s+согла/i;
const OTHER_RE = /^(?:other|другое|иное)\b/i;
const MULTI_RE = /select all|choose all|all that apply|несколько вариантов|все подходящие/i;
const GENERIC_LABEL_RE = /^(?:questions?|вопросы)$/i;

export interface ImportResult {
  content: FormContent;
  questionCount: number;
}

export function parseFormText(raw: string, lang: FormContent['lang'] = 'en'): ImportResult {
  let text = raw.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').replace(/\u00A0/g, ' ');
  const start = START_RE.exec(text);
  if (start) text = text.slice(start.index + start[0].length);

  const segments = text
    .split(new RegExp(BREAK_RE.source, 'gim'))
    .map((s) => s.trim())
    .filter((s) => s.length > 0);

  const content = defaultContent(lang);
  content.pages = [];

  let endMessage: string | null = null;
  if (segments.length > 1) {
    const last = segments[segments.length - 1];
    const lastLines = last.split('\n').filter((l) => l.trim());
    if (last.length < 300 && !lastLines.some((l) => OPTION_RE.test(l))) {
      endMessage = lastLines.join('\n');
      segments.pop();
    }
  }

  let nextTimed = false;
  let lastGroup = '';
  let questionCount = 0;

  segments.forEach((seg, idx) => {
    const lines = seg.split('\n').map((l) => l.trim()).filter((l) => l.length > 0);
    let label = '';
    if (lines.length > 1 && /^[a-zа-яё]/.test(lines[0]) && lines[0].length <= 60 && !OPTION_RE.test(lines[0])) {
      label = lines.shift()!.replace(/[:.]\s*$/, '').trim();
    }

    const blocks = parseBlocks(lines);
    const hasQuestions = blocks.some((b) => b.type !== 'heading' && b.type !== 'text');
    questionCount += blocks.filter((b) => b.type !== 'heading' && b.type !== 'text').length;

    const timed = nextTimed;
    nextTimed = TIMED_HINT_RE.test(seg);

    let group = groupFromLabel(label);
    if (group) lastGroup = group;
    else if (timed && lastGroup) group = lastGroup;

    if (GENERIC_LABEL_RE.test(label)) label = '';
    if (!label) label = autoLabel(blocks, timed, hasQuestions, group, idx);

    const page: Page = {
      id: shortId(),
      label,
      group,
      timed,
      showTimer: false,
      noReturn: timed,
      blocks,
    };
    content.pages.push(page);
  });

  if (content.pages.length === 0) content.pages = defaultContent(lang).pages;
  if (endMessage) content.endMessage = endMessage;
  return { content, questionCount };
}

function parseBlocks(lines: string[]): Block[] {
  const blocks: Block[] = [];
  let para: string[] = [];
  const flush = () => {
    if (para.length) {
      blocks.push({ id: shortId(), type: 'text', text: para.join('\n\n') });
      para = [];
    }
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    const opts: string[] = [];
    let j = i + 1;
    while (j < lines.length && OPTION_RE.test(lines[j])) {
      opts.push(lines[j].replace(OPTION_RE, '$1').trim());
      j++;
    }

    if (opts.length > 0 && !OPTION_RE.test(line)) {
      flush();
      blocks.push(makeChoice(line, opts));
      i = j - 1;
      continue;
    }

    if (i + 1 < lines.length && OPEN_RE.test(lines[i + 1])) {
      flush();
      blocks.push({ id: shortId(), type: 'long', title: cleanTitle(line), required: false });
      i += 1;
      continue;
    }

    if (OPTION_RE.test(line)) {
      // Options with no question line above: keep the text so nothing is lost.
      para.push(line.replace(OPTION_RE, '$1').trim());
      continue;
    }

    if (blocks.length === 0 && para.length === 0 && isHeadingLike(line) && lines.length > 1) {
      blocks.push({ id: shortId(), type: 'heading', text: line });
      continue;
    }

    para.push(line);
  }
  flush();
  return blocks;
}

function makeChoice(titleLine: string, rawOptions: string[]): ChoiceBlock {
  const title = cleanTitle(titleLine);
  const options: Option[] = [];
  let other = false;
  let otherLabel: string | undefined;
  for (const label of rawOptions) {
    if (OTHER_RE.test(label)) {
      other = true;
      otherLabel = label;
      continue;
    }
    const opt: Option = { id: shortId(), label };
    if (DECLINE_RE.test(label)) opt.endsForm = true;
    options.push(opt);
  }
  return {
    id: shortId(),
    type: MULTI_RE.test(title) ? 'multi' : 'single',
    title,
    required: true,
    options,
    other,
    ...(otherLabel ? { otherLabel } : {}),
  };
}

function cleanTitle(line: string): string {
  return line.replace(/^\s*\d+\s*[.)]\s*/, '').replace(/:\s*$/, '').trim();
}

function isHeadingLike(line: string): boolean {
  return line.length <= 80 && !/[.:?!…,;]$/.test(line);
}

function groupFromLabel(label: string): string {
  const l = label.toLowerCase();
  if (/out\s?loud|aloud|вслух/.test(l)) return 'Чтение вслух';
  if (/silent|про себя/.test(l)) return 'Чтение про себя';
  return '';
}

function autoLabel(blocks: Block[], timed: boolean, hasQuestions: boolean, group: string, idx: number): string {
  const suffix = group ? ` (${group.toLowerCase()})` : '';
  if (timed && hasQuestions) return `Вопросы${suffix}`;
  if (timed) return `Текст${suffix}`;
  const heading = blocks.find((b) => b.type === 'heading');
  if (heading && heading.type === 'heading') return heading.text.slice(0, 60);
  const first = blocks[0];
  if (first && first.type === 'text') {
    const s = first.text.split('\n')[0];
    return s.length > 48 ? s.slice(0, 45).trimEnd() + '…' : s;
  }
  return `Страница ${idx + 1}`;
}

/**
 * Converts HTML from the clipboard (e.g. copied from Google Docs) to the plain
 * text format above, so list bullets are not lost.
 */
export function htmlToImportText(html: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const out: string[] = [];
  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) return;
    const el = node as HTMLElement;
    const tag = el.tagName?.toLowerCase();
    if (tag === 'li') {
      out.push('* ' + (el.textContent ?? '').trim());
      return;
    }
    if (tag === 'p' || /^h[1-6]$/.test(tag ?? '')) {
      const t = (el.textContent ?? '').trim();
      if (t) out.push(t);
      return;
    }
    if (tag === 'br') {
      out.push('');
      return;
    }
    el.childNodes.forEach(walk);
  };
  doc.body.childNodes.forEach(walk);
  return out.join('\n');
}
