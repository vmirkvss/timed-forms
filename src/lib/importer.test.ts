import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseFormText } from './importer';
import { isChoice, type ChoiceBlock } from './types';

const raw = readFileSync(fileURLToPath(new URL('../templates/reading-study.txt', import.meta.url)), 'utf8');

describe('parseFormText on the research questionnaire', () => {
  const { content, questionCount } = parseFormText(raw);
  const pages = content.pages;

  it('splits into 10 pages plus a closing message', () => {
    expect(pages).toHaveLength(10);
    expect(content.endMessage).toBe('thank you for participating!');
  });

  it('times exactly the two reading pages and two question pages', () => {
    const timed = pages.map((p, i) => (p.timed ? i + 1 : 0)).filter(Boolean);
    expect(timed).toEqual([4, 6, 8, 10]);
    for (const i of [3, 5, 7, 9]) expect(pages[i].noReturn).toBe(true);
    expect(pages.every((p) => !p.showTimer)).toBe(true);
  });

  it('assigns groups for comparison', () => {
    expect(pages[3].group).toBe('Reading aloud');
    expect(pages[5].group).toBe('Reading aloud');
    expect(pages[7].group).toBe('Silent reading');
    expect(pages[9].group).toBe('Silent reading');
  });

  it('hides service labels from participants', () => {
    const allText = JSON.stringify(pages.map((p) => p.blocks));
    expect(allText).not.toContain('text for outloud reading mode');
    expect(allText).not.toContain('text silent reading mode');
    expect(allText).not.toContain('"questions');
    expect(pages[3].label).toBe('text for outloud reading mode');
  });

  it('parses the consent question with a form-ending option', () => {
    const q = pages[0].blocks.find(isChoice) as ChoiceBlock;
    expect(q.options.map((o) => o.label)).toEqual(['I agree to participate.', 'I do not agree to participate.']);
    expect(q.options[1].endsForm).toBe(true);
    expect(q.options[0].endsForm).toBeUndefined();
  });

  it('parses the language background page', () => {
    const p = pages[1];
    expect(p.blocks[0]).toMatchObject({ type: 'heading', text: 'Language Background Questionnaire' });
    const qs = p.blocks.filter((b) => b.type !== 'heading' && b.type !== 'text');
    expect(qs).toHaveLength(5);
    const l1 = qs[0] as ChoiceBlock;
    expect(l1.title).toBe('What is your first language (L1)?');
    expect(l1.other).toBe(true);
    expect(l1.options).toHaveLength(3);
    expect(qs[2]).toMatchObject({ type: 'long' });
  });

  it('parses 6 + 6 comprehension questions with 4 options each', () => {
    for (const i of [5, 9]) {
      const qs = pages[i].blocks.filter(isChoice);
      expect(qs).toHaveLength(6);
      for (const q of qs) expect(q.options).toHaveLength(4);
    }
    const first = pages[5].blocks.filter(isChoice)[0];
    expect(first.title).toBe("How effective was Gabriela's management style in Brazil and Sweden?");
    expect(first.options[0].label).toBe('It was equally effective in both countries.');
    expect(questionCount).toBe(1 + 5 + 12);
  });

  it('keeps the reading text verbatim as one text block', () => {
    const text = pages[3].blocks.find((b) => b.type === 'text');
    expect(text && text.type === 'text' && text.text.startsWith('Gabriela worked for a multinational')).toBe(true);
    expect(text && text.type === 'text' && text.text.split('\n\n')).toHaveLength(7);
  });
});

describe('parseFormText basics', () => {
  it('works without start marker and with --- separators', () => {
    const r = parseFormText('Intro text.\n---\nPick one\n* A\n* B');
    expect(r.content.pages).toHaveLength(2);
    expect(r.questionCount).toBe(1);
  });

  it('returns one empty page for empty input', () => {
    expect(parseFormText('').content.pages).toHaveLength(1);
  });
});
