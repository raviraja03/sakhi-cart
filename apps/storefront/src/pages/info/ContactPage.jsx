import { Link } from 'react-router-dom';
import { Clock, HelpCircle, Mail, MapPin, Phone } from 'lucide-react';
import { DemoSuccess, ConsentField, FormProblem } from '../../components/forms/FormParts.jsx';
import InfoPage from '../../components/info/InfoPage.jsx';
import DemoNotice from '../../components/layout/DemoNotice.jsx';
import Button from '../../components/ui/Button.jsx';
import FormField from '../../components/ui/FormField.jsx';
import Input from '../../components/ui/Input.jsx';
import Select from '../../components/ui/Select.jsx';
import Textarea from '../../components/ui/Textarea.jsx';
import { Skeleton } from '../../components/ui/Skeleton.jsx';
import { formsLive, submitContactMessage } from '../../data/api/forms.js';
import { CONTACT_TOPICS } from '../../features/enquiries/options.js';
import { contactDefaults, contactMessageSchema } from '../../features/enquiries/schemas.js';
import { useDemoForm } from '../../features/enquiries/useDemoForm.js';
import { useFaq, useSiteConfig } from '../../hooks/queries.js';
import { useT } from '../../i18n/useT.js';

function ContactForm() {
  const t = useT();
  const { form, onSubmit, mutation, result, problem, startAgain } = useDemoForm({
    schema: contactMessageSchema, defaults: contactDefaults, submit: submitContactMessage,
  });
  const { register, formState: { errors }, getValues } = form;

  if (result) {
    const v = getValues();
    return (
      <DemoSuccess
        title={formsLive ? t('enquiry.contact.received') : t('enquiry.contact.recorded')}
        result={result}
        onAgain={startAgain}
        againLabel={t('enquiry.contact.again')}
        rows={[[t('enquiry.contact.rowName'), v.fullName], [t('enquiry.contact.rowEmail'), v.email], [t('enquiry.contact.rowAbout'), t.or(`enquiry.topics.${CONTACT_TOPICS.indexOf(v.topic)}`, v.topic)], [t('enquiry.contact.rowOrder'), v.orderNumber], [t('enquiry.contact.rowMessage'), v.message]]}
      />
    );
  }

  return (
    <form onSubmit={onSubmit} noValidate aria-label={t('enquiry.contact.formLabel')} className="rounded-lg border border-line bg-white p-5 shadow-card md:p-7">
      <FormProblem>{problem}</FormProblem>
      <div className="grid gap-5 sm:grid-cols-2">
        <FormField label={t('enquiry.contact.fullName')} required error={errors.fullName?.message}>
          {(f) => <Input autoComplete="name" {...f} {...register('fullName')} />}
        </FormField>
        <FormField label={t('enquiry.contact.email')} required error={errors.email?.message}>
          {(f) => <Input type="email" autoComplete="email" {...f} {...register('email')} />}
        </FormField>
        <FormField label={t('enquiry.contact.mobileOptional')} error={errors.phone?.message} hint={t('enquiry.contact.mobileHint')}>
          {(f) => <Input type="tel" inputMode="numeric" autoComplete="tel-national" maxLength={10} {...f} {...register('phone')} />}
        </FormField>
        <FormField label={t('enquiry.contact.topic')} required error={errors.topic?.message}>
          {(f) => (
            <Select {...f} {...register('topic')}>
              <option value="">{t('enquiry.contact.chooseTopic')}</option>
              {CONTACT_TOPICS.map((topic, i) => <option key={topic} value={topic}>{t.or(`enquiry.topics.${i}`, topic)}</option>)}
            </Select>
          )}
        </FormField>
        <FormField label={t('enquiry.contact.orderOptional')} error={errors.orderNumber?.message} hint={t('enquiry.contact.orderHint')} className="sm:col-span-2">
          {(f) => <Input {...f} {...register('orderNumber')} />}
        </FormField>
        <FormField label={t('enquiry.contact.message')} required error={errors.message?.message} hint={t('enquiry.contact.messageHint')} className="sm:col-span-2">
          {(f) => <Textarea rows={6} {...f} {...register('message')} />}
        </FormField>
      </div>
      <div className="mt-5">
        <ConsentField
          id="contact-consent"
          label={formsLive ? t('enquiry.contact.consentLive') : t('enquiry.contact.consentDemo')}
          error={errors.consent?.message}
          registration={register('consent')}
        />
      </div>
      <Button type="submit" size="lg" className="mt-5" loading={mutation.isPending}>{formsLive ? t('enquiry.contact.send') : t('enquiry.contact.sendDemo')}</Button>
      <p className="mt-2 text-caption text-brown-muted">{mutation.isPending ? t('enquiry.contact.checking') : formsLive ? t('enquiry.replyOnly') : t('enquiry.nothingStored')}</p>
    </form>
  );
}

function Details() {
  const t = useT();
  const query = useSiteConfig();
  if (query.isPending) return <Skeleton className="h-64 rounded-lg" />;
  if (query.isError) return <p role="alert" className="rounded-lg border border-line bg-white p-5 text-small text-brown-muted">{t('enquiry.contact.detailsError')} <button type="button" className="text-pink underline underline-offset-4" onClick={() => query.refetch()}>{t('common.tryAgain')}</button></p>;
  const c = query.data;
  const rows = [
    { icon: Mail, label: t('enquiry.contact.email2'), value: <a href={`mailto:${c.email}`} className="text-pink underline underline-offset-4 coarse:inline-block coarse:-my-3 coarse:py-3">{c.email}</a> },
    { icon: Mail, label: t('enquiry.contact.corporate'), value: <a href={`mailto:${c.corporateEmail}`} className="text-pink underline underline-offset-4 coarse:inline-block coarse:-my-3 coarse:py-3">{c.corporateEmail}</a> },
    { icon: Phone, label: t('enquiry.contact.phone'), value: <>{c.phone} <span className="text-brown-muted">({c.phoneNote})</span></> },
    { icon: Clock, label: t('enquiry.contact.hours'), value: c.hours },
    { icon: MapPin, label: t('enquiry.contact.address'), value: c.address.map((l) => <span key={l} className="block">{l}</span>) },
  ];
  return (
    <section aria-labelledby="details-title" className="rounded-lg border border-line bg-white p-5 shadow-card">
      <h2 id="details-title" className="text-h4">{t('enquiry.contact.details')}</h2>
      <p className="mt-1 text-caption text-brown-muted">{t('enquiry.contact.sample')}</p>
      <dl className="mt-4 space-y-4">
        {rows.map(({ icon: Icon, label, value }) => (
          <div key={label} className="flex gap-3">
            <Icon className="mt-0.5 size-5 shrink-0 text-pink" aria-hidden="true" />
            <div className="min-w-0 text-small">
              <dt className="font-medium text-brown">{label}</dt>
              <dd className="mt-0.5 break-words text-brown-muted">{value}</dd>
            </div>
          </div>
        ))}
      </dl>
      <p className="mt-4 text-caption text-brown-muted">{c.responseNote}</p>
    </section>
  );
}

function FaqShortcuts() {
  const t = useT();
  const query = useFaq();
  if (query.isPending) return <Skeleton className="h-52 rounded-lg" />;
  if (query.isError) return null;
  return (
    <section aria-labelledby="shortcuts-title" className="rounded-lg bg-gold-50 p-5">
      <h2 id="shortcuts-title" className="flex items-center gap-2 text-h4"><HelpCircle className="size-5 text-marigold-text" aria-hidden="true" /> {t('enquiry.contact.quick')}</h2>
      <ul className="mt-3 space-y-1">
        {query.data.shortcuts.map((s) => (
          <li key={s.id}><Link to={`/faq#${s.id}`} className="inline-flex min-h-9 coarse:min-h-tap items-center text-small text-brown underline-offset-4 hover:text-pink hover:underline">{s.q}</Link></li>
        ))}
      </ul>
      <Link to="/faq" className="mt-3 inline-flex text-small font-semibold text-pink underline-offset-4 hover:underline coarse:min-h-tap coarse:items-center">{t('enquiry.contact.allFaqs')}</Link>
    </section>
  );
}

export default function ContactPage() {
  const t = useT();
  return (
    <InfoPage eyebrow={t('enquiry.contact.eyebrow')} title={t('enquiry.contact.title')} description={t('enquiry.contact.description')}>
      {() => (
        <div className="container-page py-10">
          {!formsLive && <DemoNotice title={t('enquiry.contact.demoTitle')} className="mb-8">
            {t('enquiry.contact.demoBody')}
          </DemoNotice>}
          <div className="grid gap-8 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
            <ContactForm />
            <div className="space-y-6">
              <Details />
              <FaqShortcuts />
            </div>
          </div>
        </div>
      )}
    </InfoPage>
  );
}
