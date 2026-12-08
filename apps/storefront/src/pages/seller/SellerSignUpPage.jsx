import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { FormProblem } from '../../components/forms/FormParts.jsx';
import InfoPage from '../../components/info/InfoPage.jsx';
import DemoNotice from '../../components/layout/DemoNotice.jsx';
import Button from '../../components/ui/Button.jsx';
import FormField from '../../components/ui/FormField.jsx';
import Input from '../../components/ui/Input.jsx';
import Select from '../../components/ui/Select.jsx';
import { authEnabled } from '../../data/auth/authClient.js';
import { useSellerAuthStore } from '../../features/auth/authStore.js';
import { contactKind, errorText } from '../../features/auth/helpers.js';
import { SELLER_TYPE_LABELS } from '../../features/seller/labels.js';

function SellerSignUp() {
  const register = useSellerAuthStore((s) => s.register);
  const verifyCode = useSellerAuthStore((s) => s.verifyCode);
  const navigate = useNavigate();
  const [form, setForm] = useState({ fullName: '', contact: '', password: '', displayName: '', sellerType: '' });
  const [step, setStep] = useState('details');
  const [code, setCode] = useState('');
  const [problem, setProblem] = useState('');
  const [fields, setFields] = useState({});
  const [busy, setBusy] = useState(false);
  const set = (key) => (event) => setForm((f) => ({ ...f, [key]: event.target.value }));
  const kind = contactKind(form.contact);

  async function run(action) {
    setProblem('');
    setFields({});
    setBusy(true);
    try {
      await action();
    } catch (error) {
      setProblem(errorText(error));
      if (error.details && typeof error.details === 'object') setFields(error.details);
    } finally {
      setBusy(false);
    }
  }

  const submitDetails = (event) => {
    event.preventDefault();
    return run(async () => {
      await register({ fullName: form.fullName.trim(), [kind]: form.contact.trim(), password: form.password, displayName: form.displayName.trim(), sellerType: form.sellerType });
      setStep('code');
    });
  };
  const submitCode = (event) => {
    event.preventDefault();
    return run(async () => {
      await verifyCode('REGISTER', form.contact.trim(), code.trim());
      navigate('/seller/application', { replace: true });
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

  const ready = form.fullName && form.contact && form.password && form.displayName && form.sellerType;
  return (
    <form onSubmit={submitDetails} aria-label="Start a seller application" className="mx-auto max-w-lg space-y-5 rounded-lg border border-line bg-white p-5 shadow-card md:p-7">
      <FormProblem>{problem}</FormProblem>
      <FormField label="Your name" required error={fields.fullName}>{(f) => <Input autoComplete="name" value={form.fullName} onChange={set('fullName')} {...f} />}</FormField>
      <FormField label="Group or enterprise name" required error={fields.displayName}>{(f) => <Input value={form.displayName} onChange={set('displayName')} {...f} />}</FormField>
      <FormField label="Type" required error={fields.sellerType}>
        {(f) => (
          <Select value={form.sellerType} onChange={set('sellerType')} {...f}>
            <option value="">Choose one</option>
            {Object.entries(SELLER_TYPE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </Select>
        )}
      </FormField>
      <FormField label="Mobile number or e-mail" required hint="We will send a code to verify it. You will use it to sign in." error={fields.email ?? fields.phone}>
        {(f) => <Input autoComplete="username" value={form.contact} onChange={set('contact')} {...f} />}
      </FormField>
      <FormField label="Password" required hint="At least 10 characters. Do not reuse a password from another site." error={fields.password}>
        {(f) => <Input type="password" autoComplete="new-password" value={form.password} onChange={set('password')} {...f} />}
      </FormField>
      <Button type="submit" size="lg" loading={busy} disabled={!ready}>Send verification code</Button>
      <p className="text-small text-brown-muted">This only creates your account. You will fill in the full application, and upload documents, after you sign in. Already started? <Link to="/seller/sign-in" className="text-pink underline underline-offset-4">Sign in</Link></p>
    </form>
  );
}

export default function SellerSignUpPage() {
  return (
    <InfoPage noindex eyebrow="Sell with us" title="Start a seller application" description="Create your account first. Nothing is submitted until you say so.">
      {() => (
        <div className="container-page py-10">
          {authEnabled ? <SellerSignUp /> : (
            <DemoNotice title="Seller applications are not open in this demo">This build is not connected to the Sakhi Cart API.</DemoNotice>
          )}
        </div>
      )}
    </InfoPage>
  );
}
