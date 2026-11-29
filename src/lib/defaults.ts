import { shortId } from './ids';
import type { Block, BlockType, FormContent, Lang, Page } from './types';

export function newPage(n: number): Page {
  return {
    id: shortId(),
    label: `Страница ${n}`,
    group: '',
    timed: false,
    showTimer: false,
    noReturn: false,
    blocks: [],
  };
}

export function newBlock(type: BlockType): Block {
  const id = shortId();
  switch (type) {
    case 'heading':
      return { id, type, text: 'Заголовок' };
    case 'text':
      return { id, type, text: '' };
    case 'single':
    case 'multi':
      return {
        id,
        type,
        title: '',
        required: true,
        other: false,
        options: [
          { id: shortId(), label: 'Вариант 1' },
          { id: shortId(), label: 'Вариант 2' },
        ],
      };
    case 'short':
    case 'long':
      return { id, type, title: '', required: false };
  }
}

export function defaultContent(lang: Lang = 'en'): FormContent {
  return {
    v: 1,
    description: '',
    lang,
    pages: [newPage(1)],
    endMessage: lang === 'ru' ? 'Спасибо за участие!' : 'Thank you for participating!',
    declineMessage:
      lang === 'ru'
        ? 'Вы отказались от участия. Ваши ответы не сохраняются. Эту страницу можно закрыть.'
        : 'You chose not to participate. No data has been recorded. You can close this page.',
    allowMultiple: false,
  };
}

/** Fills in fields that older or hand-edited forms may be missing. */
export function normalizeContent(c: Partial<FormContent> | null | undefined): FormContent {
  const d = defaultContent(c?.lang ?? 'en');
  const pages = Array.isArray(c?.pages) && c!.pages.length > 0 ? c!.pages : d.pages;
  return {
    ...d,
    ...c,
    v: 1,
    pages: pages.map((p, i) => ({
      ...newPage(i + 1),
      ...p,
      blocks: Array.isArray(p.blocks) ? p.blocks : [],
    })),
  };
}
