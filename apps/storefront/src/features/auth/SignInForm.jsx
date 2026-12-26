import { useEffect, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { FormProblem } from '../../components/forms/FormParts.jsx';
import Button from '../../components/ui/Button.jsx';
import FormField from '../../components/ui/FormField.jsx';
import Input from '../../components/ui/Input.jsx';
import { errorText, safeRedirect } from './helpers.js';
import { useT } from '../../i18n/useT.js';

function PasswordForm({ onDone, useStore, formatError }) {
  const t = useT();
  const signIn = useStore((s) => s.signIn);
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event) {
    event.preventDefault();
    setProblem('');
    setBusy(true);
    try {
      await signIn(identifier.trim(), password);
      onDone();
    } catch (error) {
      setProblem(formatError(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} aria-label={t('account.signIn.withPassword')} className="space-y-5">
      <FormProblem>{problem}</FormProblem>
      <FormField label={t('account.signIn.contact')} required>
        {(f) => <Input autoComplete="username" value={identifier} onChange={(e) => setIdentifier(e.target.value)} {...f} />}
      </FormField>
      <FormField label={t('account.signIn.password')} required>
        {(f) => <Input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} {...f} />}
      </FormField>
      <Button type="submit" size="lg" loading={busy} disabled={!identifier || !password}>{t('account.signIn.submit')}</Button>
    </form>
  );
}

function CodeForm({ onDone, useStore, formatError }) {
  const t = useT();
  const requestCode = useStore((s) => s.requestCode);
  const verifyCode = useStore((s) => s.verifyCode);
  const [destination, setDestination] = useState('');
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState('');
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);

  async function run(action) {
    setProblem('');
    setBusy(true);
    try {
      await action();
    } catch (error) {
      setProblem(formatError(error));
    } finally {
      setBusy(false);
    }
  }

  const send = (event) => {
    event.preventDefault();
    return run(async () => { await requestCode(destination.trim()); setSent(true); });
  };
  const verify = (event) => {
    event.preventDefault();
    return run(async () => { await verifyCode('LOGIN', destination.trim(), code.trim()); onDone(); });
  };

  return (
    <form onSubmit={sent ? verify : send} aria-label={t('account.signIn.withCode')} className="space-y-5">
      <FormProblem>{problem}</FormProblem>
      <FormField label={t('account.signIn.contact')} required hint={sent ? undefined : t('account.signIn.codeHint')}>
        {(f) => <Input autoComplete="username" value={destination} onChange={(e) => setDestination(e.target.value)} disabled={sent} {...f} />}
      </FormField>
      {sent && (
        <>
          <p role="status" className="text-small text-brown-muted">{t('account.signIn.codeSent')}</p>
          <FormField label={t('account.signIn.codeLabel')} required>
            {(f) => <Input inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} {...f} />}
          </FormField>
        </>
      )}
      <div className="flex flex-wrap gap-3">
        <Button type="submit" size="lg" loading={busy} disabled={!destination || (sent && code.length !== 6)}>{sent ? t('account.signIn.verify') : t('account.signIn.sendCode')}</Button>
        {sent && <Button type="button" variant="ghost" onClick={() => { setSent(false); setCode(''); }}>{t('account.signIn.otherContact')}</Button>}
      </div>
    </form>
  );
}

/**
 * The sign-in card for one portal. useStore picks the portal's auth store, defaultTarget is where to go afterwards (unless a
 * protected page sent the visitor here), allowCode shows the one-time-code option and signUp the link for new people.
 * formatError turns a failed request into the sentence shown; the seller portal passes one that translates by error code.
 */
export default function SignInForm({ useStore, defaultTarget, allowCode = true, signUp, formatError = errorText }) {
  const t = useT();
  const status = useStore((s) => s.status);
  const restore = useStore((s) => s.restore);
  const navigate = useNavigate();
  const location = useLocation();
  const [mode, setMode] = useState('password');
  const target = safeRedirect(location.state?.from, defaultTarget);
  useEffect(() => { restore(); }, [restore]);

  if (status === 'authenticated') return <Navigate to={target} replace />;
  const done = () => navigate(target, { replace: true });

  return (
    <div className="container-page py-10">
      <div className="mx-auto max-w-md rounded-lg border border-line bg-white p-5 shadow-card md:p-7">
        {allowCode && (
          <div role="tablist" aria-label={t('account.signIn.method')} className="mb-6 grid grid-cols-2 gap-1 rounded-md bg-brown-50 p-1 text-small font-medium">
            {[['password', t('account.signIn.password')], ['code', t('account.signIn.code')]].map(([id, label]) => (
              <button key={id} type="button" role="tab" aria-selected={mode === id} onClick={() => setMode(id)}
                className={`min-h-9 coarse:min-h-tap rounded-md ${mode === id ? 'bg-white text-pink shadow-card' : 'text-brown-muted'}`}>{label}</button>
            ))}
          </div>
        )}
        {mode === 'password' || !allowCode ? <PasswordForm onDone={done} useStore={useStore} formatError={formatError} /> : <CodeForm onDone={done} useStore={useStore} formatError={formatError} />}
        {signUp && <p className="mt-6 text-small text-brown-muted">{signUp.prompt} <Link to={signUp.to} className="text-pink underline underline-offset-4">{signUp.label}</Link></p>}
      </div>
    </div>
  );
}
