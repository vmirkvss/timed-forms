import type { Lang } from '../lib/types';

const en = {
  next: 'Next',
  back: 'Back',
  submit: 'Submit',
  required: 'This question is required.',
  specify: 'Please specify.',
  fixErrors: 'Please answer the required questions.',
  pageOf: (a: number, b: number) => `Page ${a} of ${b}`,
  sending: 'Sending your answers…',
  retrying: 'No connection. We will keep trying, please keep this page open.',
  retryNow: 'Try again',
  closed: 'This form is no longer accepting responses.',
  notFound: 'This form does not exist or is not published yet.',
  loadError: 'Could not load the form. Check your connection and try again.',
  already: 'You have already completed this form. Thank you!',
  code: 'Your participant code',
  yourAnswer: 'Your answer',
  other: 'Other',
  optional: 'optional',
  saved: 'Your answers have been recorded.',
};

const ru: typeof en = {
  next: 'Далее',
  back: 'Назад',
  submit: 'Отправить',
  required: 'Это обязательный вопрос.',
  specify: 'Уточните ответ.',
  fixErrors: 'Ответьте на обязательные вопросы.',
  pageOf: (a, b) => `Страница ${a} из ${b}`,
  sending: 'Отправляем ответы…',
  retrying: 'Нет соединения. Повторяем попытку, не закрывайте страницу.',
  retryNow: 'Повторить',
  closed: 'Форма больше не принимает ответы.',
  notFound: 'Форма не найдена или ещё не опубликована.',
  loadError: 'Не удалось загрузить форму. Проверьте соединение и попробуйте снова.',
  already: 'Вы уже прошли эту форму. Спасибо!',
  code: 'Ваш код участника',
  yourAnswer: 'Ваш ответ',
  other: 'Другое',
  optional: 'необязательно',
  saved: 'Ваши ответы сохранены.',
};

export type Strings = typeof en;
export function strings(lang: Lang): Strings {
  return lang === 'ru' ? ru : en;
}
