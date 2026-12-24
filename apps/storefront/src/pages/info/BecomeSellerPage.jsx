import { Link } from 'react-router-dom';
import { Check } from 'lucide-react';
import { ConsentField, DemoSuccess, FormProblem } from '../../components/forms/FormParts.jsx';
import InfoPage from '../../components/info/InfoPage.jsx';
import DemoNotice from '../../components/layout/DemoNotice.jsx';
import Button from '../../components/ui/Button.jsx';
import FormField from '../../components/ui/FormField.jsx';
import Input from '../../components/ui/Input.jsx';
import Select from '../../components/ui/Select.jsx';
import Textarea from '../../components/ui/Textarea.jsx';
import { indianStates } from '../../constants/india.js';
import { submitSellerInterest } from '../../data/api/forms.js';
import { SELLER_GROUP_TYPES } from '../../features/enquiries/options.js';
import { authEnabled } from '../../data/auth/authClient.js';
import OnboardingGuide from '../../features/seller/OnboardingGuide.jsx';
import { sellerInterestDefaults, sellerInterestSchema } from '../../features/enquiries/schemas.js';
import { useDemoForm } from '../../features/enquiries/useDemoForm.js';
import { useT } from '../../i18n/useT.js';

function InterestForm() {
  const t = useT();
  const typeLabel = (value) => t.or(`enquiry.groupTypes.${value}`, SELLER_GROUP_TYPES.find((g) => g.value === value)?.label);
  const { form, onSubmit, mutation, result, problem, startAgain } = useDemoForm({
    schema: sellerInterestSchema, defaults: sellerInterestDefaults, submit: submitSellerInterest,
  });
  const { register, formState: { errors }, getValues } = form;

  if (result) {
    const v = getValues();
    return (
      <DemoSuccess
        title={t('enquiry.seller.recorded')}
        result={result}
        onAgain={startAgain}
        againLabel={t('enquiry.seller.again')}
        rows={[
          [t('enquiry.seller.rowName'), v.fullName], [t('enquiry.seller.rowGroup'), v.groupName],
          [t('enquiry.seller.rowType'), typeLabel(v.groupType)], [t('enquiry.seller.rowState'), v.state], [t('enquiry.seller.rowCraft'), v.craft],
        ]}
      >
        <p className="mt-5 text-small text-brown-muted">{t.rich('enquiry.seller.after', { link: (s) => <Link to="/seller-agreement" className="text-pink underline underline-offset-4">{s}</Link> })}</p>
      </DemoSuccess>
    );
  }

  return (
    <form onSubmit={onSubmit} noValidate aria-label={t('enquiry.seller.formLabel')} className="rounded-lg border border-line bg-white p-5 shadow-card md:p-7">
      <FormProblem>{problem}</FormProblem>
      <div className="grid gap-5 sm:grid-cols-2">
        <FormField label={t('enquiry.seller.name')} required error={errors.fullName?.message}>
          {(f) => <Input autoComplete="name" {...f} {...register('fullName')} />}
        </FormField>
        <FormField label={t('enquiry.seller.mobile')} required error={errors.phone?.message} hint={t('enquiry.contact.mobileHint')}>
          {(f) => <Input type="tel" inputMode="numeric" autoComplete="tel-national" maxLength={10} {...f} {...register('phone')} />}
        </FormField>
        <FormField label={t('enquiry.seller.email')} required error={errors.email?.message} className="sm:col-span-2">
          {(f) => <Input type="email" autoComplete="email" {...f} {...register('email')} />}
        </FormField>
        <FormField label={t('enquiry.seller.group')} required error={errors.groupName?.message} className="sm:col-span-2">
          {(f) => <Input {...f} {...register('groupName')} />}
        </FormField>
        <FormField label={t('enquiry.seller.type')} required error={errors.groupType?.message}>
          {(f) => (
            <Select {...f} {...register('groupType')}>
              <option value="">{t('enquiry.chooseOne')}</option>
              {SELLER_GROUP_TYPES.map((g) => <option key={g.value} value={g.value}>{typeLabel(g.value)}</option>)}
            </Select>
          )}
        </FormField>
        <FormField label={t('enquiry.seller.state')} required error={errors.state?.message}>
          {(f) => (
            <Select autoComplete="address-level1" {...f} {...register('state')}>
              <option value="">{t('enquiry.seller.chooseState')}</option>
              {indianStates.map((s) => <option key={s} value={s}>{s}</option>)}
            </Select>
          )}
        </FormField>
        <FormField label={t('enquiry.seller.craft')} required error={errors.craft?.message} hint={t('enquiry.seller.craftHint')} className="sm:col-span-2">
          {(f) => <Input {...f} {...register('craft')} />}
        </FormField>
        <FormField label={t('enquiry.seller.about')} error={errors.about?.message} hint={t('enquiry.seller.aboutHint')} className="sm:col-span-2">
          {(f) => <Textarea rows={4} {...f} {...register('about')} />}
        </FormField>
      </div>
      <div className="mt-5">
        <ConsentField
          id="seller-consent"
          label={t('enquiry.seller.consent')}
          error={errors.consent?.message}
          registration={register('consent')}
        />
      </div>
      <Button type="submit" size="lg" className="mt-5" loading={mutation.isPending}>{t('enquiry.seller.send')}</Button>
      <p className="mt-2 text-caption text-brown-muted">{mutation.isPending ? t('enquiry.checking') : t('enquiry.nothingStored')}</p>
    </form>
  );
}

// The lists are in i18n/messages/enquiry.js (enquiry.seller.whoList, docsList); these are their lengths.
const WHO = [0, 1, 2, 3];
const DOCS = [0, 1, 2, 3, 4];

function LiveApplication() {
  const t = useT();
  return (
    <div className="container-page py-10">
      <div className="grid gap-8 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="space-y-8">
          <section aria-labelledby="who-title" className="rounded-lg border border-line bg-white p-5 shadow-card md:p-7">
            <h2 id="who-title" className="text-h3">{t('enquiry.seller.who')}</h2>
            <ul className="mt-3 space-y-2">{WHO.map((i) => <li key={i} className="flex items-start gap-2"><Check className="mt-1 size-4 shrink-0 text-leaf" aria-hidden="true" />{t(`enquiry.seller.whoList.${i}`)}</li>)}</ul>
          </section>
          <section aria-labelledby="docs-title" className="rounded-lg border border-line bg-white p-5 shadow-card md:p-7">
            <h2 id="docs-title" className="text-h3">{t('enquiry.seller.docs')}</h2>
            <p className="mt-2 text-small text-brown-muted">{t('enquiry.seller.docsBody')}</p>
            <ul className="mt-3 space-y-3 text-small">{DOCS.map((i) => <li key={i}><span className="font-medium text-brown">{t(`enquiry.seller.docsList.${i}.0`)}</span><span className="block text-brown-muted">{t(`enquiry.seller.docsList.${i}.1`)}</span></li>)}</ul>
          </section>
          <section aria-labelledby="after-title" className="rounded-lg border border-line bg-white p-5 shadow-card md:p-7">
            <h2 id="after-title" className="text-h3">{t('enquiry.seller.good')}</h2>
            <ul className="mt-3 list-disc space-y-2 pl-5 text-small text-brown-muted">
              <li>{t('enquiry.seller.good1')}</li>
              <li>{t('enquiry.seller.good2')}</li>
              <li>{t('enquiry.seller.good3')}</li>
              <li>{t.rich('enquiry.seller.good4', { link: (s) => <Link to="/seller-agreement" className="text-pink underline underline-offset-4">{s}</Link> })}</li>
            </ul>
          </section>
        </div>
        <aside aria-labelledby="steps-title" className="space-y-6 lg:sticky lg:top-28 lg:self-start">
          <div className="rounded-lg border border-line bg-white p-5 shadow-card">
            <h2 id="steps-title" className="text-h3">{t('enquiry.seller.how')}</h2>
            <OnboardingGuide className="mt-4 space-y-4" />
          </div>
          <div className="flex flex-wrap gap-3">
            <Button as={Link} to="/seller/sign-up" size="lg">{t('enquiry.seller.start')}</Button>
            <Button as={Link} to="/seller/sign-in" size="lg" variant="secondary">{t('enquiry.seller.already')}</Button>
          </div>
        </aside>
      </div>
    </div>
  );
}

// Titles and texts are in i18n/messages/enquiry.js (enquiry.seller.steps).
const steps = [0, 1, 2, 3];

export default function BecomeSellerPage() {
  const t = useT();
  return (
    <InfoPage
      eyebrow={t('enquiry.seller.eyebrow')}
      title={t('enquiry.seller.title')}
      description={t('enquiry.seller.description')}
    >
      {() => authEnabled ? <LiveApplication /> : (
        <div className="container-page py-10">
          <DemoNotice title={t('enquiry.seller.demoTitle')} className="mb-8">
            {t('enquiry.seller.demoBody')}
          </DemoNotice>
          <div className="grid gap-8 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
            <InterestForm />
            <aside aria-labelledby="steps-title" className="lg:sticky lg:top-28 lg:self-start">
              <h2 id="steps-title" className="text-h3">{t('enquiry.seller.intended')}</h2>
              <ol className="mt-4 space-y-4">
                {steps.map((i) => (
                  <li key={i} className="flex gap-3">
                    <span className="grid size-8 shrink-0 place-items-center rounded-full bg-leaf text-small font-semibold text-white" aria-hidden="true">{i + 1}</span>
                    <div>
                      <h3 className="text-h4">{t(`enquiry.seller.steps.${i}.0`)}</h3>
                      <p className="mt-0.5 text-small text-brown-muted">{t(`enquiry.seller.steps.${i}.1`)}</p>
                    </div>
                  </li>
                ))}
              </ol>
              <ul className="mt-6 space-y-2 rounded-lg bg-gold-50 p-5 text-small text-brown">
                {[0, 1, 2].map((i) => (
                  <li key={i} className="flex items-start gap-2"><Check className="mt-0.5 size-4 shrink-0 text-leaf" aria-hidden="true" />{t(`enquiry.seller.benefits.${i}`)}</li>
                ))}
              </ul>
              <p className="mt-4 text-small text-brown-muted">{t.rich('enquiry.seller.readDraft', { agreement: (s) => <Link to="/seller-agreement" className="text-pink underline underline-offset-4">{s}</Link>, sakhis: (s) => <Link to="/meet-our-sakhis" className="text-pink underline underline-offset-4">{s}</Link> })}</p>
            </aside>
          </div>
        </div>
      )}
    </InfoPage>
  );
}
