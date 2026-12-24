import { Link } from 'react-router-dom';
import { Gift, ListChecks, Palette } from 'lucide-react';
import { ConsentField, DemoSuccess, FormProblem } from '../../components/forms/FormParts.jsx';
import InfoPage from '../../components/info/InfoPage.jsx';
import DemoNotice from '../../components/layout/DemoNotice.jsx';
import Button from '../../components/ui/Button.jsx';
import FormField from '../../components/ui/FormField.jsx';
import Input from '../../components/ui/Input.jsx';
import Select from '../../components/ui/Select.jsx';
import Textarea from '../../components/ui/Textarea.jsx';
import { formsLive, submitCorporateEnquiry } from '../../data/api/forms.js';
import { BUDGET_RANGES, PRODUCT_INTERESTS } from '../../features/enquiries/options.js';
import { corporateDefaults, corporateSchema, localToday } from '../../features/enquiries/schemas.js';
import { useDemoForm } from '../../features/enquiries/useDemoForm.js';
import { formatDate } from '../../lib/format.js';
import { useT } from '../../i18n/useT.js';

function EnquiryForm() {
  const t = useT();
  const budgetLabel = (value) => t.or(`enquiry.budgets.${value}`, BUDGET_RANGES.find((b) => b.value === value)?.label);
  const { form, onSubmit, mutation, result, problem, startAgain } = useDemoForm({
    schema: corporateSchema, defaults: corporateDefaults, submit: submitCorporateEnquiry,
  });
  const { register, formState: { errors }, getValues } = form;

  if (result) {
    const v = getValues();
    return (
      <DemoSuccess
        title={formsLive ? t('enquiry.corporate.received') : t('enquiry.corporate.recorded')}
        result={result}
        onAgain={startAgain}
        againLabel={t('enquiry.corporate.again')}
        rows={[
          [t('enquiry.corporate.rowCompany'), v.companyName], [t('enquiry.corporate.rowContact'), v.contactPerson], [t('enquiry.corporate.rowEmail'), v.email], [t('enquiry.corporate.rowMobile'), v.phone],
          [t('enquiry.corporate.rowProduct'), t.or(`enquiry.productInterests.${PRODUCT_INTERESTS.indexOf(v.productInterest)}`, v.productInterest)], [t('enquiry.corporate.rowQuantity'), v.quantity],
          [t('enquiry.corporate.rowBudget'), budgetLabel(v.budgetRange)],
          [t('enquiry.corporate.rowNeeded'), v.deliveryDate && formatDate(v.deliveryDate)], [t('enquiry.corporate.rowLocation'), v.deliveryLocation],
          [t('enquiry.corporate.rowCustom'), v.customisation],
        ]}
      >
        <p className="mt-5 text-small text-brown-muted">{formsLive ? t('enquiry.corporate.afterLive') : t('enquiry.corporate.afterDemo')}</p>
      </DemoSuccess>
    );
  }

  return (
    <form onSubmit={onSubmit} noValidate aria-label={t('enquiry.corporate.formLabel')} className="rounded-lg border border-line bg-white p-5 shadow-card md:p-7">
      <FormProblem>{problem}</FormProblem>

      <fieldset>
        <legend className="text-h4">{t('enquiry.corporate.org')}</legend>
        <div className="mt-4 grid gap-5 sm:grid-cols-2">
          <FormField label={t('enquiry.corporate.company')} required error={errors.companyName?.message} className="sm:col-span-2">
            {(f) => <Input autoComplete="organization" {...f} {...register('companyName')} />}
          </FormField>
          <FormField label={t('enquiry.corporate.contactPerson')} required error={errors.contactPerson?.message}>
            {(f) => <Input autoComplete="name" {...f} {...register('contactPerson')} />}
          </FormField>
          <FormField label={t('enquiry.contact.email')} required error={errors.email?.message}>
            {(f) => <Input type="email" autoComplete="email" {...f} {...register('email')} />}
          </FormField>
          <FormField label={t('enquiry.corporate.mobile')} required error={errors.phone?.message} hint={t('enquiry.contact.mobileHint')}>
            {(f) => <Input type="tel" inputMode="numeric" autoComplete="tel-national" maxLength={10} {...f} {...register('phone')} />}
          </FormField>
        </div>
      </fieldset>

      <fieldset className="mt-8">
        <legend className="text-h4">{t('enquiry.corporate.need')}</legend>
        <div className="mt-4 grid gap-5 sm:grid-cols-2">
          <FormField label={t('enquiry.corporate.product')} required error={errors.productInterest?.message}>
            {(f) => (
              <Select {...f} {...register('productInterest')}>
                <option value="">{t('enquiry.chooseOne')}</option>
                {PRODUCT_INTERESTS.map((p, i) => <option key={p} value={p}>{t.or(`enquiry.productInterests.${i}`, p)}</option>)}
              </Select>
            )}
          </FormField>
          <FormField label={t('enquiry.corporate.quantity')} required error={errors.quantity?.message} hint={t('enquiry.corporate.quantityHint')}>
            {(f) => <Input inputMode="numeric" maxLength={7} {...f} {...register('quantity')} />}
          </FormField>
          <FormField label={t('enquiry.corporate.budget')} required error={errors.budgetRange?.message}>
            {(f) => (
              <Select {...f} {...register('budgetRange')}>
                <option value="">{t('enquiry.corporate.chooseRange')}</option>
                {BUDGET_RANGES.map((b) => <option key={b.value} value={b.value}>{budgetLabel(b.value)}</option>)}
              </Select>
            )}
          </FormField>
          <FormField label={t('enquiry.corporate.date')} required error={errors.deliveryDate?.message}>
            {(f) => <Input type="date" min={localToday()} {...f} {...register('deliveryDate')} />}
          </FormField>
          <FormField label={t('enquiry.corporate.location')} required error={errors.deliveryLocation?.message} hint={t('enquiry.corporate.locationHint')} className="sm:col-span-2">
            {(f) => <Input autoComplete="address-level2" {...f} {...register('deliveryLocation')} />}
          </FormField>
          <FormField label={t('enquiry.corporate.custom')} error={errors.customisation?.message} hint={t('enquiry.corporate.customHint')} className="sm:col-span-2">
            {(f) => <Textarea rows={5} {...f} {...register('customisation')} />}
          </FormField>
        </div>
      </fieldset>

      <div className="mt-6">
        <ConsentField
          id="corporate-consent"
          label={formsLive ? t('enquiry.corporate.consentLive') : t('enquiry.corporate.consentDemo')}
          error={errors.consent?.message}
          registration={register('consent')}
        />
      </div>
      <Button type="submit" size="lg" className="mt-5" loading={mutation.isPending}>{formsLive ? t('enquiry.corporate.send') : t('enquiry.corporate.sendDemo')}</Button>
      <p className="mt-2 text-caption text-brown-muted">{mutation.isPending ? t('enquiry.corporate.checking') : formsLive ? t('enquiry.replyOnly') : t('enquiry.nothingStored')}</p>
    </form>
  );
}

const info = [
  { icon: Gift, title: 'goodFor', text: 'goodForText' },
  { icon: Palette, title: 'customTitle', text: 'customText' },
  { icon: ListChecks, title: 'include', text: 'includeText' },
];

export default function CorporateEnquiryPage() {
  const t = useT();
  return (
    <InfoPage
      eyebrow={t('enquiry.corporate.eyebrow')}
      title={t('enquiry.corporate.title')}
      description={t('enquiry.corporate.description')}
    >
      {() => (
        <div className="container-page py-10">
          {!formsLive && <DemoNotice title={t('enquiry.corporate.demoTitle')} className="mb-8">
            {t('enquiry.corporate.demoBody')}
          </DemoNotice>}
          <div className="grid gap-8 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
            <EnquiryForm />
            <aside aria-label={t('enquiry.corporate.asideLabel')} className="space-y-4 lg:sticky lg:top-28 lg:self-start">
              {info.map(({ icon: Icon, title, text }) => (
                <div key={title} className="flex gap-3 rounded-lg bg-gold-50 p-5">
                  <Icon className="mt-0.5 size-5 shrink-0 text-marigold-text" aria-hidden="true" />
                  <div>
                    <h2 className="text-h4">{t(`enquiry.corporate.${title}`)}</h2>
                    <p className="mt-1 text-small text-brown-muted">{t(`enquiry.corporate.${text}`)}</p>
                  </div>
                </div>
              ))}
              <p className="text-small text-brown-muted">
                {t.rich('enquiry.corporate.ideas', { festive: (s) => <Link to="/collections/festive-gifting" className="text-pink underline underline-offset-4">{s}</Link>, wedding: (s) => <Link to="/collections/wedding-favours" className="text-pink underline underline-offset-4">{s}</Link>, faq: (s) => <Link to="/faq" className="text-pink underline underline-offset-4">{s}</Link> })}
              </p>
            </aside>
          </div>
        </div>
      )}
    </InfoPage>
  );
}
