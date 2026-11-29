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
    `You now have access to the form “${title}” in Timed Forms: you can edit it, publish it and see responses and statistics.`,
    '',
    `1. Open ${site}`,
    `2. Sign in or create an account with ${email} and confirm the email using the link we send you.`,
    '3. The form will appear under “My forms”.',
    '',
    `Direct link to the form: ${form}`,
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
      setError('Check the email address.');
      return;
    }
    if (value === me.email.toLowerCase() || value === access?.owner_email) {
      setError('This person already has full access.');
      return;
    }
    if (access?.members.some((m) => m.email === value)) {
      setError('This person already has access.');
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
    ? `mailto:${encodeURIComponent(lastAdded)}?subject=${encodeURIComponent(`Access to the form “${title}”`)}&body=${encodeURIComponent(text)}`
    : '';

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Share access"
      footer={
        <button type="button" className="btn btn-secondary" onClick={onClose}>
          Done
        </button>
      }
    >
      <div className="stack-lg">
        <p className="muted small">
          People with access can do everything the owner can: edit and publish the form, view and delete responses,
          export CSV and share it with others. Only the owner can delete the form itself.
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
            Give access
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
              Access for <strong>{lastAdded}</strong> added. The site does not send emails itself, so let the person
              know:
            </p>
            <div className="row gap-8 wrap">
              <a className="btn btn-primary btn-sm" href={mailto}>
                Write an email
              </a>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={async () => {
                  setCopied(await copyText(text));
                  setTimeout(() => setCopied(false), 1600);
                }}
              >
                {copied ? 'Copied' : 'Copy invitation'}
              </button>
            </div>
          </div>
        )}

        <div>
          <div className="field-label">People with access</div>
          {!access && !error && <p className="muted small">Loading…</p>}
          {access && (
            <ul className="people">
              <li>
                <span className="people-email">{access.owner_email ?? '—'}</span>
                <span className="muted small">owner{access.owner_email === me.email.toLowerCase() ? ' (you)' : ''}</span>
              </li>
              {access.members.map((m) => (
                <li key={m.email}>
                  <span className="people-email">{m.email}</span>
                  <span className="muted small">
                    {m.email === me.email.toLowerCase()
                      ? 'full access (you)'
                      : m.registered
                        ? 'full access'
                        : 'has not signed up yet'}
                  </span>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm text-danger"
                    disabled={busy}
                    onClick={() => void remove(m.email)}
                  >
                    {m.email === me.email.toLowerCase() ? 'Leave' : 'Remove'}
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
