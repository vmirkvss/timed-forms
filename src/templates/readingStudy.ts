import raw from './reading-study.txt?raw';
import { parseFormText } from '../lib/importer';
import { isChoice, type AnswerKeys, type FormContent } from '../lib/types';

export const READING_STUDY_TITLE = 'Reading mode and comprehension (pilot)';

/**
 * Draft answer key, chosen from the meaning of the texts. Every entry starts
 * unconfirmed: the researcher has to confirm it in the builder.
 * [start of question title, start of the correct option]
 */
const DRAFT_KEY: Array<[string, string]> = [
  ["How effective was Gabriela's management style", 'It worked well in Brazil but not in Sweden'],
  ["Why did Gabriela's Swedish team question", 'They were accustomed to a more democratic'],
  ["How did Gabriela feel about her Swedish manager", 'She was dissatisfied with his approach'],
  ["What was the outcome of Gabriela's open conversation", 'It helped them understand their different expectations'],
  ["What was the main reason for Gabriela's difficulties", 'There were cultural differences in expectations'],
  ['What does the author suggest about people from high and low', 'They can work together effectively through mutual understanding'],
  ['The sharing economy does not involve', 'businesses selling their goods to people'],
  ['People can now sell things more easily because', 'there are now online platforms'],
  ['Parents might want to sell their baby clothes', 'they want to make back some of the money'],
  ['Which of these is something that the author says we might underutilise', "Clothes our babies don't or can't wear"],
  ['It might be a problem for unregulated individuals', 'what they sell might be of a lower quality'],
  ['What might be a good title for this article', 'The rise of the sharing economy'],
];

export function buildReadingStudy(): { title: string; content: FormContent; keys: AnswerKeys } {
  const { content } = parseFormText(raw, 'en');
  content.description = '';
  const keys: AnswerKeys = {};
  for (const page of content.pages) {
    for (const b of page.blocks) {
      if (!isChoice(b)) continue;
      const entry = DRAFT_KEY.find(([q]) => b.title.startsWith(q));
      if (!entry) continue;
      const opt = b.options.find((o) => o.label.startsWith(entry[1]));
      if (opt) keys[b.id] = { correct: [opt.id], confirmed: false };
    }
  }
  return { title: READING_STUDY_TITLE, content, keys };
}
