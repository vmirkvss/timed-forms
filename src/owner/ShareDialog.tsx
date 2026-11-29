import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { addMember, getAccess, removeMember, type FormAccess } from './api';
import { appUrl } from '../lib/config';
import { copyText, Modal } from './ui';
import { useMe } from './session';

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

function inviteText(title: string, formId: string, email: string): string {
  const site = appUrl('/');
  const form = appUrl(`/forms/${formId}/edit`);
  return [
    `Вам открыт доступ к форме «${title}» в Timed Forms: можно редактировать её, публиковать и смотреть ответы и статистику.`,
    '',
    `1. Откройте ${site}`,
    `2. Войдите или зарегистрируйтесь с адресом ${email} и подтвердите email по ссылке из письма.`,
    '3. Форма появится в разделе «Мои формы».',
    '',
    `Прямая ссылка на форму: ${form}`,
  ].join('\n');
}

export function ShareDialog({
  open,
  onClose,
  formId,
  title,
}: {
  open: boolean;
  onClose: () => void;
  formId: string;
  title: string;
}) {
  const me = useMe();
  const [access, setAccess] = useState<FormAccess | null>(null);
  const [error, setError] = useState('');
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [lastAdded, setLastAdded] = useState('');
  const [copied, setCopied] = useState(false);

  const load = useCallback(() => {
    setError('');
    getAccess(formId)
      .then(setAccess)
      .catch((e: Error) => setError(e.message));
  }, [formId]);

  useEffect(() => {
    if (open) {
      setLastAdded('');
      load();
    }
  }, [open, load]);

  const add = async (e: FormEvent) => {
    e.preventDefault();
    const value = email.trim().toLowerCase();
    setError('');
    if (!EMAIL_RE.test(value)) {
      setError('Проверьте адрес email.');
      return;
    }
    if (value === me.email.toLowerCase() || value === access?.owner_email) {
      setError('У этого человека уже есть полный доступ.');
      return;
    }
    if (access?.members.some((m) => m.email === value)) {
      setError('У этого человека уже есть доступ.');
      return;
    }
    setBusy(true);
    try {
      await addMember(formId, value);
      setEmail('');
      setLastAdded(value);
      load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const remove = async (target: string) => {
    setBusy(true);
    setError('');
    try {
      await removeMember(formId, target);
      if (lastAdded === target) setLastAdded('');
      if (target === me.email.toLowerCase()) {
        window.location.hash = '#/';
        return;
      }
      load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const text = lastAdded ? inviteText(title, formId, lastAdded) : '';
  const mailto = lastAdded
    ? `mailto:${encodeURIComponent(lastAdded)}?subject=${encodeURIComponent(`Доступ к форме «${title}»`)}&body=${encodeURIComponent(text)}`
    : '';

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Совместный доступ"
      footer={
        <button type="button" className="btn btn-secondary" onClick={onClose}>
          Готово
        </button>
      }
    >
      <div className="stack-lg">
        <p className="muted small">
          Человек с доступом может всё то же, что и владелец: менять форму, публиковать её, смотреть и удалять ответы,
          выгружать CSV и давать доступ другим. Удалить саму форму может только владелец.
        </p>

        <form className="share-add" onSubmit={add}>
          <label className="field grow">
            <span className="field-label">Email</span>
            <input
              className="input"
              type="email"
              inputMode="email"
              autoComplete="off"
              placeholder="name@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>
          <button className="btn btn-primary" type="submit" disabled={busy || !email.trim()}>
            Дать доступ
          </button>
        </form>

        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}

        {lastAdded && (
          <div className="share-invite" role="status">
            <p>
              Доступ для <strong>{lastAdded}</strong> добавлен. Сайт сам писем не отправляет, поэтому сообщите человеку
              о доступе:
            </p>
            <div className="row gap-8 wrap">
              <a className="btn btn-primary btn-sm" href={mailto}>
                Написать письмо
              </a>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={async () => {
                  setCopied(await copyText(text));
                  setTimeout(() => setCopied(false), 1600);
                }}
              >
                {copied ? 'Скопировано' : 'Скопировать приглашение'}
              </button>
            </div>
          </div>
        )}

        <div>
          <div className="field-label">У кого есть доступ</div>
          {!access && !error && <p className="muted small">Загрузка…</p>}
          {access && (
            <ul className="people">
              <li>
                <span className="people-email">{access.owner_email ?? '—'}</span>
                <span className="muted small">владелец{access.owner_email === me.email.toLowerCase() ? ' (вы)' : ''}</span>
              </li>
              {access.members.map((m) => (
                <li key={m.email}>
                  <span className="people-email">{m.email}</span>
                  <span className="muted small">
                    {m.email === me.email.toLowerCase()
                      ? 'полный доступ (вы)'
                      : m.registered
                        ? 'полный доступ'
                        : 'ждёт регистрации на сайте'}
                  </span>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm text-danger"
                    disabled={busy}
                    onClick={() => void remove(m.email)}
                  >
                    {m.email === me.email.toLowerCase() ? 'Выйти из доступа' : 'Убрать'}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </Modal>
  );
}
