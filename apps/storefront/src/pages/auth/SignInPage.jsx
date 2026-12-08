import { useEffect, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { FormProblem } from '../../components/forms/FormParts.jsx';
import InfoPage from '../../components/info/InfoPage.jsx';
import DemoNotice from '../../components/layout/DemoNotice.jsx';
import Button from '../../components/ui/Button.jsx';
import FormField from '../../components/ui/FormField.jsx';
import Input from '../../components/ui/Input.jsx';
import { authEnabled } from '../../data/auth/authClient.js';
import { useAuthStore } from '../../features/auth/authStore.js';
import { errorText, safeRedirect } from '../../features/auth/helpers.js';

function PasswordForm({ onDone }) {
  const signIn = useAuthStore((s) => s.signIn);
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

function CodeForm({ onDone }) {
  const requestCode = useAuthStore((s) => s.requestCode);
  const verifyCode = useAuthStore((s) => s.verifyCode);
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

function SignIn() {
  const status = useAuthStore((s) => s.status);
  const restore = useAuthStore((s) => s.restore);
  const navigate = useNavigate();
  const location = useLocation();
  const [mode, setMode] = useState('password');
  const target = safeRedirect(location.state?.from);
  useEffect(() => { restore(); }, [restore]);

  if (status === 'authenticated') return <Navigate to={target} replace />;

  return (
    <div className="container-page py-10">
      <div className="mx-auto max-w-md rounded-lg border border-line bg-white p-5 shadow-card md:p-7">
        <div role="tablist" aria-label="Sign-in method" className="mb-6 grid grid-cols-2 gap-1 rounded-md bg-brown-50 p-1 text-small font-medium">
          {[['password', 'Password'], ['code', 'One-time code']].map(([id, label]) => (
            <button key={id} type="button" role="tab" aria-selected={mode === id} onClick={() => setMode(id)}
              className={`min-h-9 rounded-md ${mode === id ? 'bg-white text-pink shadow-card' : 'text-brown-muted'}`}>{label}</button>
          ))}
        </div>
        {mode === 'password' ? <PasswordForm onDone={() => navigate(target, { replace: true })} /> : <CodeForm onDone={() => navigate(target, { replace: true })} />}
        <p className="mt-6 text-small text-brown-muted">New here? <Link to="/sign-up" className="text-pink underline underline-offset-4">Create an account</Link></p>
      </div>
    </div>
  );
}

function Unavailable() {
  return (
    <div className="container-page py-10">
      <DemoNotice title="Sign-in is not switched on in this demo">
        This build is not connected to the Sakhi Cart API, so there are no accounts. Your cart, wishlist and demo orders stay in this browser.
        {' '}<Link to="/account" className="text-pink underline underline-offset-4">Go to the demo account page</Link>.
      </DemoNotice>
    </div>
  );
}

export default function SignInPage() {
  return (
    <InfoPage noindex eyebrow="Welcome back" title="Sign in" description="Sign in to see your profile, addresses and orders.">
      {() => (authEnabled ? <SignIn /> : <Unavailable />)}
    </InfoPage>
  );
}
