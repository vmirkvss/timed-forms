import { useState, type FormEvent } from 'react';
import { supabase } from './api';

type Mode = 'in' | 'up' | 'reset';

function redirectUrl(): string {
  return window.location.origin + window.location.pathname;
}

function authError(msg: string): string {
  if (/Invalid login credentials/i.test(msg)) return 'Неверный email или пароль.';
  if (/Email not confirmed/i.test(msg)) return 'Email не подтверждён. Откройте письмо со ссылкой.';
  if (/already registered/i.test(msg)) return 'Такой email уже зарегистрирован. Войдите.';
  if (/Password should be/i.test(msg)) return 'Пароль слишком короткий: минимум 6 символов.';
  if (/rate limit/i.test(msg)) return 'Слишком много попыток. Подождите минуту.';
  if (/fetch/i.test(msg)) return 'Нет соединения с сервером.';
  return msg;
}

export function AuthScreen() {
  const [mode, setMode] = useState<Mode>('in');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    setInfo('');
    try {
      if (mode === 'in') {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
      } else if (mode === 'up') {
        const { data, error } = await supabase.auth.signUp({
          email,
          password,
          options: { emailRedirectTo: redirectUrl() },
        });
        if (error) throw error;
        if (!data.session) setInfo('Мы отправили письмо со ссылкой для подтверждения. Откройте его в этом же браузере.');
      } else {
        const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: redirectUrl() });
        if (error) throw error;
        setInfo('Если такой email зарегистрирован, на него пришло письмо со ссылкой для смены пароля.');
      }
    } catch (err) {
      setError(authError((err as Error).message));
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="auth">
      <section className="auth-intro">
        <div className="brand brand-lg">
          <span className="brand-mark" aria-hidden="true" />
          Timed Forms
        </div>
        <p className="auth-lead">
          Формы и опросники, в которых можно включить секундомер на отдельных страницах. Удобно для исследований
          чтения: время чтения текста и время ответов на вопросы записываются для каждого участника.
        </p>
        <ul className="auth-points">
          <li>Секундомер включается для каждой страницы отдельно и не виден участнику</li>
          <li>Ответы, время и баллы по каждому участнику</li>
          <li>Сравнение групп и выгрузка в CSV для Excel и SPSS</li>
        </ul>
      </section>

      <section className="auth-card" aria-labelledby="auth-title">
        <h1 id="auth-title" className="h2">
          {mode === 'in' ? 'Вход' : mode === 'up' ? 'Регистрация' : 'Сброс пароля'}
        </h1>
        <form onSubmit={submit} className="stack">
          <label className="field">
            <span className="field-label">Email</span>
            <input
              className="input"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>
          {mode !== 'reset' && (
            <label className="field">
              <span className="field-label">Пароль</span>
              <input
                className="input"
                type="password"
                autoComplete={mode === 'in' ? 'current-password' : 'new-password'}
                minLength={6}
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </label>
          )}
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          {info && (
            <p className="form-info" role="status">
              {info}
            </p>
          )}
          <button className="btn btn-primary btn-block" type="submit" disabled={busy}>
            {busy ? 'Подождите…' : mode === 'in' ? 'Войти' : mode === 'up' ? 'Создать аккаунт' : 'Отправить ссылку'}
          </button>
        </form>
        <div className="auth-switch">
          {mode === 'in' ? (
            <>
              <button type="button" className="link" onClick={() => setMode('up')}>
                Создать аккаунт
              </button>
              <button type="button" className="link" onClick={() => setMode('reset')}>
                Забыли пароль?
              </button>
            </>
          ) : (
            <button type="button" className="link" onClick={() => setMode('in')}>
              У меня уже есть аккаунт
            </button>
          )}
        </div>
      </section>
    </main>
  );
}

export function NewPasswordScreen({ onDone }: { onDone: () => void }) {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    const { error } = await supabase.auth.updateUser({ password });
    setBusy(false);
    if (error) setError(authError(error.message));
    else {
      onDone();
      window.location.reload();
    }
  };

  return (
    <main className="center-page">
      <section className="auth-card">
        <h1 className="h2">Новый пароль</h1>
        <form onSubmit={submit} className="stack">
          <label className="field">
            <span className="field-label">Пароль</span>
            <input
              className="input"
              type="password"
              autoComplete="new-password"
              minLength={6}
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
          {error && <p className="form-error">{error}</p>}
          <button className="btn btn-primary btn-block" disabled={busy}>
            Сохранить
          </button>
        </form>
      </section>
    </main>
  );
}
