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
import { useT } from '../../i18n/useT.js';

function SignUp() {
  const t = useT();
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
      <form onSubmit={submitCode} aria-label={t('account.signUp.verifyLabel')} className="mx-auto max-w-md space-y-5 rounded-lg border border-line bg-white p-5 shadow-card md:p-7">
        <FormProblem>{problem}</FormProblem>
        <p role="status" className="text-small text-brown-muted">{t('account.signUp.codeSent')}</p>
        <FormField label={t('account.signIn.codeLabel')} required>
          {(f) => <Input inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} {...f} />}
        </FormField>
        <div className="flex flex-wrap gap-3">
          <Button type="submit" size="lg" loading={busy} disabled={code.length !== 6}>{t('account.signUp.verify')}</Button>
          <Button type="button" variant="ghost" onClick={() => { setStep('details'); setCode(''); setProblem(''); }}>{t('common.back')}</Button>
        </div>
      </form>
    );
  }

  return (
    <form onSubmit={submitDetails} aria-label={t('account.signUp.title')} className="mx-auto max-w-md space-y-5 rounded-lg border border-line bg-white p-5 shadow-card md:p-7">
      <FormProblem>{problem}</FormProblem>
      <FormField label={t('account.signUp.fullName')} required>
        {(f) => <Input autoComplete="name" value={form.fullName} onChange={set('fullName')} {...f} />}
      </FormField>
      <FormField label={t('account.signIn.contact')} required hint={t('account.signUp.contactHint')}>
        {(f) => <Input autoComplete="username" value={form.contact} onChange={set('contact')} {...f} />}
      </FormField>
      {kind === 'email' && (
        <FormField label={t('account.signIn.password')} required hint={t('account.signUp.passwordHint')}>
          {(f) => <Input type="password" autoComplete="new-password" value={form.password} onChange={set('password')} {...f} />}
        </FormField>
      )}
      <Button type="submit" size="lg" loading={busy} disabled={!form.fullName || !form.contact || (kind === 'email' && !form.password)}>{t('account.signUp.send')}</Button>
      <p className="text-small text-brown-muted">{t('account.signUp.already')} <Link to="/sign-in" className="text-pink underline underline-offset-4">{t('account.signIn.submit')}</Link></p>
    </form>
  );
}

export default function SignUpPage() {
  const t = useT();
  return (
    <InfoPage noindex eyebrow={t('account.signUp.eyebrow')} title={t('account.signUp.title')} description={t('account.signUp.description')}>
      {() => (
        <div className="container-page py-10">
          {authEnabled ? <SignUp /> : (
            <DemoNotice title={t('account.signUp.offTitle')}>
              {t('account.signUp.offBody')}
            </DemoNotice>
          )}
        </div>
      )}
    </InfoPage>
  );
}
