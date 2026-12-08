import { useEffect, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { FormProblem } from '../../components/forms/FormParts.jsx';
import Button from '../../components/ui/Button.jsx';
import FormField from '../../components/ui/FormField.jsx';
import Input from '../../components/ui/Input.jsx';
import { errorText, safeRedirect } from './helpers.js';

function PasswordForm({ onDone, useStore }) {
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
      setProblem(errorText(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} aria-label="Sign in with password" className="space-y-5">
      <FormProblem>{problem}</FormProblem>
      <FormField label="Email or mobile number" required>
        {(f) => <Input autoComplete="username" value={identifier} onChange={(e) => setIdentifier(e.target.value)} {...f} />}
      </FormField>
      <FormField label="Password" required>
        {(f) => <Input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} {...f} />}
      </FormField>
      <Button type="submit" size="lg" loading={busy} disabled={!identifier || !password}>Sign in</Button>
    </form>
  );
}

function CodeForm({ onDone, useStore }) {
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
      setProblem(errorText(error));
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
    <form onSubmit={sent ? verify : send} aria-label="Sign in with a one-time code" className="space-y-5">
      <FormProblem>{problem}</FormProblem>
      <FormField label="Email or mobile number" required hint={sent ? undefined : 'We will send a 6-digit code if this account exists.'}>
        {(f) => <Input autoComplete="username" value={destination} onChange={(e) => setDestination(e.target.value)} disabled={sent} {...f} />}
      </FormField>
      {sent && (
        <>
          <p role="status" className="text-small text-brown-muted">If that account exists, a code has been sent. It expires in 5 minutes.</p>
          <FormField label="6-digit code" required>
            {(f) => <Input inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} {...f} />}
          </FormField>
        </>
      )}
      <div className="flex flex-wrap gap-3">
        <Button type="submit" size="lg" loading={busy} disabled={!destination || (sent && code.length !== 6)}>{sent ? 'Verify and sign in' : 'Send code'}</Button>
        {sent && <Button type="button" variant="ghost" onClick={() => { setSent(false); setCode(''); }}>Use a different contact</Button>}
      </div>
    </form>
  );
}

/**
 * The sign-in card for one portal. useStore picks the portal's auth store, defaultTarget is where to go afterwards (unless a
 * protected page sent the visitor here), allowCode shows the one-time-code option and signUp the link for new people.
 */
export default function SignInForm({ useStore, defaultTarget, allowCode = true, signUp }) {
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
          <div role="tablist" aria-label="Sign-in method" className="mb-6 grid grid-cols-2 gap-1 rounded-md bg-brown-50 p-1 text-small font-medium">
            {[['password', 'Password'], ['code', 'One-time code']].map(([id, label]) => (
              <button key={id} type="button" role="tab" aria-selected={mode === id} onClick={() => setMode(id)}
                className={`min-h-9 rounded-md ${mode === id ? 'bg-white text-pink shadow-card' : 'text-brown-muted'}`}>{label}</button>
            ))}
          </div>
        )}
        {mode === 'password' || !allowCode ? <PasswordForm onDone={done} useStore={useStore} /> : <CodeForm onDone={done} useStore={useStore} />}
        {signUp && <p className="mt-6 text-small text-brown-muted">{signUp.prompt} <Link to={signUp.to} className="text-pink underline underline-offset-4">{signUp.label}</Link></p>}
      </div>
    </div>
  );
}
