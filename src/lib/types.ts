export type Lang = 'en' | 'ru';

export interface Option {
  id: string;
  label: string;
  /** Choosing this option ends the form (e.g. "I do not agree to participate"). */
  endsForm?: boolean;
}

export interface HeadingBlock {
  id: string;
  type: 'heading';
  text: string;
}

export interface TextBlock {
  id: string;
  type: 'text';
  text: string;
}

export interface ChoiceBlock {
  id: string;
  type: 'single' | 'multi';
  title: string;
  required: boolean;
  options: Option[];
  /** Adds an "Other" option with its own text field. */
  other: boolean;
  otherLabel?: string;
}

export interface TextAnswerBlock {
  id: string;
  type: 'short' | 'long';
  title: string;
  required: boolean;
}

export type QuestionBlock = ChoiceBlock | TextAnswerBlock;
export type Block = HeadingBlock | TextBlock | QuestionBlock;
export type BlockType = Block['type'];

export interface Page {
  id: string;
  /** Internal label, never shown to participants. Used in stats and CSV. */
  label: string;
  /** Group for comparisons, e.g. "Reading aloud". */
  group: string;
  /** Measure time spent on this page. */
  timed: boolean;
  /** Show the running stopwatch to the participant. */
  showTimer: boolean;
  /** Once the participant moves forward past this page they cannot come back to it. */
  noReturn: boolean;
  blocks: Block[];
}

export interface FormContent {
  v: 1;
  description: string;
  lang: Lang;
  pages: Page[];
  endMessage: string;
  declineMessage: string;
  allowMultiple: boolean;
}

export interface KeyEntry {
  correct: string[];
  confirmed: boolean;
}
export type AnswerKeys = Record<string, KeyEntry>;

export const OTHER_ID = '__other';

export interface AnswerValue {
  choice?: string[];
  other?: string;
  text?: string;
}
export type Answers = Record<string, AnswerValue>;

export interface TimingRecord {
  /** Total time on the page, including time the tab was hidden. */
  durationMs: number;
  /** Part of durationMs when the tab was in the background. */
  hiddenMs: number;
  blurCount: number;
  visits: number;
  reloads: number;
  startedAt: string;
  endedAt: string | null;
}
export type Timings = Record<string, TimingRecord>;

export type ResponseStatus = 'in_progress' | 'completed' | 'declined';

export interface FormRow {
  id: string;
  owner_id: string;
  title: string;
  content: FormContent;
  published: boolean;
  created_at: string;
  updated_at: string;
}

export interface ResponseRow {
  id: string;
  form_id: string;
  participant_code: string;
  status: ResponseStatus;
  answers: Answers;
  timings: Timings;
  meta: Record<string, unknown>;
  last_page: number;
  seq: number;
  created_at: string;
  updated_at: string;
}

export function isQuestion(b: Block): b is QuestionBlock {
  return b.type === 'single' || b.type === 'multi' || b.type === 'short' || b.type === 'long';
}

export function isChoice(b: Block): b is ChoiceBlock {
  return b.type === 'single' || b.type === 'multi';
}
