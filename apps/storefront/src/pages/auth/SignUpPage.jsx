import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { FormProblem } from '../../components/forms/FormParts.jsx';
import InfoPage from '../../components/info/InfoPage.jsx';
import DemoNotice from '../../components/layout/DemoNotice.jsx';
import Button from '../../components/ui/Button.jsx';
import FormField from '../../components/ui/FormField.jsx';
import Input from '../../components/ui/Input.jsx';
import { authEnabled } from '../../data/auth/authClient.js';
import { useAuthStore } from '../../features/auth/authStore.js';
import { contactKind, errorText } from '../../features/auth/helpers.js';

function SignUp() {
  const register = useAuthStore((s) => s.register);
  const verifyCode = useAuthStore((s) => s.verifyCode);
  const navigate = useNavigate();
  const [form, setForm] = useState({ fullName: '', contact: '', password: '' });
  const [step, setStep] = useState('details');
  const [code, setCode] = useState('');
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (key) => (event) => setForm((f) => ({ ...f, [key]: event.target.value }));
  const kind = contactKind(form.contact);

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

  const submitDetails = (event) => {
    event.preventDefault();
    return run(async () => {
      const contact = form.contact.trim();
      await register({ fullName: form.fullName.trim(), [kind]: contact, ...(kind === 'email' && { password: form.password }) });
      setStep('code');
    });
  };
  const submitCode = (event) => {
    event.preventDefault();
    return run(async () => {
      await verifyCode('REGISTER', form.contact.trim(), code.trim());
      navigate('/account/profile', { replace: true });
    });
  };

  if (step === 'code') {
    return (
      <form onSubmit={submitCode} aria-label="Verify your contact" className="mx-auto max-w-md space-y-5 rounded-lg border border-line bg-white p-5 shadow-card md:p-7">
        <FormProblem>{problem}</FormProblem>
        <p role="status" className="text-small text-brown-muted">If this contact can be registered, we have sent a 6-digit code to it. It expires in 5 minutes.</p>
        <FormField label="6-digit code" required>
          {(f) => <Input inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} {...f} />}
        </FormField>
        <div className="flex flex-wrap gap-3">
          <Button type="submit" size="lg" loading={busy} disabled={code.length !== 6}>Verify and continue</Button>
          <Button type="button" variant="ghost" onClick={() => { setStep('details'); setCode(''); setProblem(''); }}>Back</Button>
        </div>
      </form>
    );
  }

  return (
    <form onSubmit={submitDetails} aria-label="Create an account" className="mx-auto max-w-md space-y-5 rounded-lg border border-line bg-white p-5 shadow-card md:p-7">
      <FormProblem>{problem}</FormProblem>
      <FormField label="Full name" required>
        {(f) => <Input autoComplete="name" value={form.fullName} onChange={set('fullName')} {...f} />}
      </FormField>
      <FormField label="Email or mobile number" required hint="We will send a code to verify it.">
        {(f) => <Input autoComplete="username" value={form.contact} onChange={set('contact')} {...f} />}
      </FormField>
      {kind === 'email' && (
        <FormField label="Password" required hint="At least 10 characters. Do not reuse a password from another site.">
          {(f) => <Input type="password" autoComplete="new-password" value={form.password} onChange={set('password')} {...f} />}
        </FormField>
      )}
      <Button type="submit" size="lg" loading={busy} disabled={!form.fullName || !form.contact || (kind === 'email' && !form.password)}>Send verification code</Button>
      <p className="text-small text-brown-muted">Already registered? <Link to="/sign-in" className="text-pink underline underline-offset-4">Sign in</Link></p>
    </form>
  );
}

export default function SignUpPage() {
  return (
    <InfoPage noindex eyebrow="Join Sakhi Cart" title="Create an account" description="Save addresses and follow your orders.">
      {() => (
        <div className="container-page py-10">
          {authEnabled ? <SignUp /> : (
            <DemoNotice title="Accounts are not switched on in this demo">
              This build is not connected to the Sakhi Cart API. You can still browse and try the demo checkout without an account.
            </DemoNotice>
          )}
        </div>
      )}
    </InfoPage>
  );
}
