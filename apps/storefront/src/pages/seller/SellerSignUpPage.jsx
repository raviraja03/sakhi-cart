import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { FormProblem } from '../../components/forms/FormParts.jsx';
import InfoPage from '../../components/info/InfoPage.jsx';
import DemoNotice from '../../components/layout/DemoNotice.jsx';
import Button from '../../components/ui/Button.jsx';
import FormField from '../../components/ui/FormField.jsx';
import Input from '../../components/ui/Input.jsx';
import Select from '../../components/ui/Select.jsx';
import { Skeleton } from '../../components/ui/Skeleton.jsx';
import ErrorState from '../../components/ui/ErrorState.jsx';
import { authEnabled } from '../../data/auth/authClient.js';
import { useSellerAuthStore } from '../../features/auth/authStore.js';
import LocationFields from '../../features/seller/LocationFields.jsx';
import { joinError, openStatesText, signUpBody, signUpReady } from '../../features/seller/joinHelpers.js';
import { useOptions } from '../../features/seller/sellerApi.js';
import { useT } from '../../i18n/useT.js';

const SELLER_TYPES = ['SHG', 'ARTISAN', 'HOME_ENTREPRENEUR', 'COOPERATIVE', 'OTHER'];
const EMPTY = { fullName: '', phone: '', regionId: '', districtId: '', displayName: '', sellerType: '', email: '', password: '' };

/**
 * Seller sign-up (client feedback, Phase 6): the seller name, mobile number, state and district are required; the
 * other details are optional here and are completed on the application page. The mobile number is verified with a code.
 */
export function SellerSignUp({ locations }) {
  const t = useT();
  const register = useSellerAuthStore((s) => s.register);
  const verifyCode = useSellerAuthStore((s) => s.verifyCode);
  const navigate = useNavigate();
  const [form, setForm] = useState(EMPTY);
  const [step, setStep] = useState('details');
  const [code, setCode] = useState('');
  const [problem, setProblem] = useState('');
  const [fields, setFields] = useState({});
  const [busy, setBusy] = useState(false);
  const set = (key) => (event) => setForm((f) => ({ ...f, [key]: event.target.value }));
  const s = (key, vars) => t(`sellerJoin.signUp.${key}`, vars);
  const optional = (key) => `${s(key)} ${s('optional')}`;

  async function run(action) {
    setProblem('');
    setFields({});
    setBusy(true);
    try {
      await action();
    } catch (error) {
      const shown = joinError(t, error);
      setProblem(shown.problem);
      setFields(shown.fields);
    } finally {
      setBusy(false);
    }
  }

  const submitDetails = (event) => {
    event.preventDefault();
    return run(async () => {
      await register(signUpBody(form));
      setStep('code');
    });
  };
  const submitCode = (event) => {
    event.preventDefault();
    return run(async () => {
      await verifyCode('REGISTER', form.phone.trim(), code.trim());
      navigate('/seller/application', { replace: true });
    });
  };

  if (step === 'code') {
    return (
      <form onSubmit={submitCode} aria-label={s('codeFormLabel')} className="mx-auto max-w-md space-y-5 rounded-lg border border-line bg-white p-5 shadow-card md:p-7">
        <FormProblem>{problem}</FormProblem>
        <p role="status" className="text-small text-brown-muted">{s('codeSent')}</p>
        {form.email.trim() && <p role="note" className="rounded-md bg-gold-50 p-3 text-small text-brown">{t('sellerJoin.signUp.emailSaved', { email: form.email.trim() })}</p>}
        <FormField label={s('codeLabel')} required>
          {(f) => <Input inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} {...f} />}
        </FormField>
        <div className="flex flex-wrap gap-3">
          <Button type="submit" size="lg" loading={busy} disabled={code.length !== 6}>{s('verify')}</Button>
          <Button type="button" variant="ghost" onClick={() => { setStep('details'); setCode(''); setProblem(''); }}>{s('back')}</Button>
        </div>
      </form>
    );
  }

  if (!locations.length) {
    return <DemoNotice title={s('noStates')} />;
  }

  return (
    <form onSubmit={submitDetails} aria-label={s('formLabel')} className="mx-auto max-w-lg space-y-6 rounded-lg border border-line bg-white p-5 shadow-card md:p-7" noValidate>
      <FormProblem>{problem}</FormProblem>

      <fieldset className="space-y-5">
        <legend className="text-h4">{s('requiredTitle')}</legend>
        <p className="-mt-2 text-small text-brown-muted">{s('requiredIntro')}</p>
        <FormField label={s('sellerName')} required hint={s('sellerNameHint')} error={fields.fullName}>
          {(f) => <Input autoComplete="name" value={form.fullName} onChange={set('fullName')} {...f} />}
        </FormField>
        <FormField label={s('mobile')} required hint={s('mobileHint')} error={fields.phone}>
          {(f) => <Input type="tel" inputMode="tel" autoComplete="tel" value={form.phone} onChange={set('phone')} {...f} />}
        </FormField>
        <LocationFields
          locations={locations}
          value={{ regionId: form.regionId, districtId: form.districtId }}
          onChange={(next) => setForm((f) => ({ ...f, ...next }))}
          errors={fields}
        />
        <p className="text-caption text-brown-muted">{s('openStates', { states: openStatesText(t, locations) })}</p>
      </fieldset>

      <fieldset className="space-y-5 border-t border-line pt-5">
        <legend className="text-h4">{s('optionalTitle')}</legend>
        <p className="-mt-2 text-small text-brown-muted">{s('optionalIntro')}</p>
        <FormField label={optional('groupName')} hint={s('groupNameHint')} error={fields.displayName}>
          {(f) => <Input value={form.displayName} onChange={set('displayName')} {...f} />}
        </FormField>
        <FormField label={optional('sellerType')} error={fields.sellerType}>
          {(f) => (
            <Select value={form.sellerType} onChange={set('sellerType')} {...f}>
              <option value="">{s('chooseType')}</option>
              {SELLER_TYPES.map((type) => <option key={type} value={type}>{t(`sellerJoin.sellerTypes.${type}`)}</option>)}
            </Select>
          )}
        </FormField>
        <FormField label={optional('email')} hint={s('emailHint')} error={fields.email}>
          {(f) => <Input type="email" autoComplete="email" value={form.email} onChange={set('email')} {...f} />}
        </FormField>
        <FormField label={optional('password')} hint={s('passwordHint')} error={fields.password}>
          {(f) => <Input type="password" autoComplete="new-password" value={form.password} onChange={set('password')} {...f} />}
        </FormField>
      </fieldset>

      <Button type="submit" size="lg" loading={busy} disabled={!signUpReady(form)}>{s('submit')}</Button>
      <p className="text-small text-brown-muted">
        {s('afterNote')} {s('already')} <Link to="/seller/sign-in" className="text-pink underline underline-offset-4">{s('signIn')}</Link>
      </p>
    </form>
  );
}

function SignUpLoader() {
  const t = useT();
  const options = useOptions();
  if (options.isPending) return <Skeleton className="mx-auto h-96 max-w-lg rounded-lg" />;
  if (options.isError) return <ErrorState title={t('sellerJoin.errors.generic')} onRetry={() => options.refetch()} />;
  return <SellerSignUp locations={options.data.locations ?? []} />;
}

export default function SellerSignUpPage() {
  const t = useT();
  return (
    <InfoPage noindex eyebrow={t('sellerJoin.signUp.eyebrow')} title={t('sellerJoin.signUp.title')} description={t('sellerJoin.signUp.description')}>
      {() => (
        <div className="container-page py-10">
          {authEnabled ? <SignUpLoader /> : (
            <DemoNotice title={t('sellerJoin.signUp.demoTitle')}>{t('sellerJoin.signUp.demoBody')}</DemoNotice>
          )}
        </div>
      )}
    </InfoPage>
  );
}
