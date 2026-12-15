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

function ContactForm() {
  const { form, onSubmit, mutation, result, problem, startAgain } = useDemoForm({
    schema: contactMessageSchema, defaults: contactDefaults, submit: submitContactMessage,
  });
  const { register, formState: { errors }, getValues } = form;

  if (result) {
    const v = getValues();
    return (
      <DemoSuccess
        title={formsLive ? "Message received" : "Demo message recorded"}
        result={result}
        onAgain={startAgain}
        againLabel="Write another message"
        rows={[['Name', v.fullName], ['Email', v.email], ['About', v.topic], ['Order number', v.orderNumber], ['Message', v.message]]}
      />
    );
  }

  return (
    <form onSubmit={onSubmit} noValidate aria-label="Contact form" className="rounded-lg border border-line bg-white p-5 shadow-card md:p-7">
      <FormProblem>{problem}</FormProblem>
      <div className="grid gap-5 sm:grid-cols-2">
        <FormField label="Full name" required error={errors.fullName?.message}>
          {(f) => <Input autoComplete="name" {...f} {...register('fullName')} />}
        </FormField>
        <FormField label="Email address" required error={errors.email?.message}>
          {(f) => <Input type="email" autoComplete="email" {...f} {...register('email')} />}
        </FormField>
        <FormField label="Mobile number (optional)" error={errors.phone?.message} hint="10-digit Indian mobile number">
          {(f) => <Input type="tel" inputMode="numeric" autoComplete="tel-national" maxLength={10} {...f} {...register('phone')} />}
        </FormField>
        <FormField label="Your message is about" required error={errors.topic?.message}>
          {(f) => (
            <Select {...f} {...register('topic')}>
              <option value="">Choose a topic</option>
              {CONTACT_TOPICS.map((t) => <option key={t} value={t}>{t}</option>)}
            </Select>
          )}
        </FormField>
        <FormField label="Order number (optional)" error={errors.orderNumber?.message} hint="For example DEMO-ABC12XYZ" className="sm:col-span-2">
          {(f) => <Input {...f} {...register('orderNumber')} />}
        </FormField>
        <FormField label="Message" required error={errors.message?.message} hint="Up to 1000 characters" className="sm:col-span-2">
          {(f) => <Textarea rows={6} {...f} {...register('message')} />}
        </FormField>
      </div>
      <div className="mt-5">
        <ConsentField
          id="contact-consent"
          label={formsLive ? 'I agree that Sakhi Cart may contact me about this message.' : 'I understand this is a demo: my message will not be sent to anyone.'}
          error={errors.consent?.message}
          registration={register('consent')}
        />
      </div>
      <Button type="submit" size="lg" className="mt-5" loading={mutation.isPending}>{formsLive ? 'Send message' : 'Send demo message'}</Button>
      <p className="mt-2 text-caption text-brown-muted">{mutation.isPending ? 'Checking your message… please do not refresh.' : formsLive ? 'We use these details only to reply to you.' : 'Nothing is sent or stored. Please do not enter real personal details.'}</p>
    </form>
  );
}

function Details() {
  const query = useSiteConfig();
  if (query.isPending) return <Skeleton className="h-64 rounded-lg" />;
  if (query.isError) return <p role="alert" className="rounded-lg border border-line bg-white p-5 text-small text-brown-muted">We could not load the contact details. <button type="button" className="text-pink underline underline-offset-4" onClick={() => query.refetch()}>Try again</button></p>;
  const c = query.data;
  const rows = [
    { icon: Mail, label: 'Email', value: <a href={`mailto:${c.email}`} className="text-pink underline underline-offset-4">{c.email}</a> },
    { icon: Mail, label: 'Corporate and bulk gifting', value: <a href={`mailto:${c.corporateEmail}`} className="text-pink underline underline-offset-4">{c.corporateEmail}</a> },
    { icon: Phone, label: 'Phone', value: <>{c.phone} <span className="text-brown-muted">({c.phoneNote})</span></> },
    { icon: Clock, label: 'Hours', value: c.hours },
    { icon: MapPin, label: 'Address', value: c.address.map((l) => <span key={l} className="block">{l}</span>) },
  ];
  return (
    <section aria-labelledby="details-title" className="rounded-lg border border-line bg-white p-5 shadow-card">
      <h2 id="details-title" className="text-h4">Contact details</h2>
      <p className="mt-1 text-caption text-brown-muted">Sample details for the demo. They are not real contacts.</p>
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
  const query = useFaq();
  if (query.isPending) return <Skeleton className="h-52 rounded-lg" />;
  if (query.isError) return null;
  return (
    <section aria-labelledby="shortcuts-title" className="rounded-lg bg-gold-50 p-5">
      <h2 id="shortcuts-title" className="flex items-center gap-2 text-h4"><HelpCircle className="size-5 text-marigold-text" aria-hidden="true" /> Quick answers</h2>
      <ul className="mt-3 space-y-1">
        {query.data.shortcuts.map((s) => (
          <li key={s.id}><Link to={`/faq#${s.id}`} className="inline-flex min-h-9 items-center text-small text-brown underline-offset-4 hover:text-pink hover:underline">{s.q}</Link></li>
        ))}
      </ul>
      <Link to="/faq" className="mt-3 inline-flex text-small font-semibold text-pink underline-offset-4 hover:underline">See all FAQs</Link>
    </section>
  );
}

export default function ContactPage() {
  return (
    <InfoPage eyebrow="Get in touch" title="Contact Us" description="Send us a message, or find a quick answer first.">
      {() => (
        <div className="container-page py-10">
          {!formsLive && <DemoNotice title="This contact form is a demo" className="mb-8">
            Your message is checked in your browser and then discarded. Nobody receives it, and the contact details on this page are samples.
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
