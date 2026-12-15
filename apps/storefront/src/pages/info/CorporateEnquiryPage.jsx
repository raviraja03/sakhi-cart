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

function EnquiryForm() {
  const { form, onSubmit, mutation, result, problem, startAgain } = useDemoForm({
    schema: corporateSchema, defaults: corporateDefaults, submit: submitCorporateEnquiry,
  });
  const { register, formState: { errors }, getValues } = form;

  if (result) {
    const v = getValues();
    return (
      <DemoSuccess
        title={formsLive ? 'Enquiry received' : 'Demo enquiry recorded'}
        result={result}
        onAgain={startAgain}
        againLabel="Start another enquiry"
        rows={[
          ['Company', v.companyName], ['Contact person', v.contactPerson], ['Email', v.email], ['Mobile', v.phone],
          ['Product or category', v.productInterest], ['Quantity', v.quantity],
          ['Budget', BUDGET_RANGES.find((b) => b.value === v.budgetRange)?.label],
          ['Needed by', v.deliveryDate && formatDate(v.deliveryDate)], ['Delivery location', v.deliveryLocation],
          ['Customisation', v.customisation],
        ]}
      >
        <p className="mt-5 text-small text-brown-muted">{formsLive ? 'Our corporate team will contact you about a quote. Availability and customisation depend on the makers.' : 'In the live marketplace this is where you would be told that your enquiry was received and how the team will respond. This demo makes no promise of a quote or a reply.'}</p>
      </DemoSuccess>
    );
  }

  return (
    <form onSubmit={onSubmit} noValidate aria-label="Corporate and bulk enquiry form" className="rounded-lg border border-line bg-white p-5 shadow-card md:p-7">
      <FormProblem>{problem}</FormProblem>

      <fieldset>
        <legend className="text-h4">Your organisation</legend>
        <div className="mt-4 grid gap-5 sm:grid-cols-2">
          <FormField label="Company or organisation name" required error={errors.companyName?.message} className="sm:col-span-2">
            {(f) => <Input autoComplete="organization" {...f} {...register('companyName')} />}
          </FormField>
          <FormField label="Contact person" required error={errors.contactPerson?.message}>
            {(f) => <Input autoComplete="name" {...f} {...register('contactPerson')} />}
          </FormField>
          <FormField label="Email address" required error={errors.email?.message}>
            {(f) => <Input type="email" autoComplete="email" {...f} {...register('email')} />}
          </FormField>
          <FormField label="Mobile number" required error={errors.phone?.message} hint="10-digit Indian mobile number">
            {(f) => <Input type="tel" inputMode="numeric" autoComplete="tel-national" maxLength={10} {...f} {...register('phone')} />}
          </FormField>
        </div>
      </fieldset>

      <fieldset className="mt-8">
        <legend className="text-h4">What you need</legend>
        <div className="mt-4 grid gap-5 sm:grid-cols-2">
          <FormField label="Product or category" required error={errors.productInterest?.message}>
            {(f) => (
              <Select {...f} {...register('productInterest')}>
                <option value="">Choose one</option>
                {PRODUCT_INTERESTS.map((p) => <option key={p} value={p}>{p}</option>)}
              </Select>
            )}
          </FormField>
          <FormField label="Required quantity" required error={errors.quantity?.message} hint="Approximate number of items">
            {(f) => <Input inputMode="numeric" maxLength={7} {...f} {...register('quantity')} />}
          </FormField>
          <FormField label="Budget range" required error={errors.budgetRange?.message}>
            {(f) => (
              <Select {...f} {...register('budgetRange')}>
                <option value="">Choose a range</option>
                {BUDGET_RANGES.map((b) => <option key={b.value} value={b.value}>{b.label}</option>)}
              </Select>
            )}
          </FormField>
          <FormField label="Needed by (delivery date)" required error={errors.deliveryDate?.message}>
            {(f) => <Input type="date" min={localToday()} {...f} {...register('deliveryDate')} />}
          </FormField>
          <FormField label="Delivery location" required error={errors.deliveryLocation?.message} hint="City or town, and state" className="sm:col-span-2">
            {(f) => <Input autoComplete="address-level2" {...f} {...register('deliveryLocation')} />}
          </FormField>
          <FormField label="Customisation requirements (optional)" error={errors.customisation?.message} hint="Branding, packaging, colours, messages or anything else. Up to 1000 characters." className="sm:col-span-2">
            {(f) => <Textarea rows={5} {...f} {...register('customisation')} />}
          </FormField>
        </div>
      </fieldset>

      <div className="mt-6">
        <ConsentField
          id="corporate-consent"
          label={formsLive ? 'I agree that Sakhi Cart may contact me about this enquiry.' : 'I understand this is a demo: my enquiry will not be sent to anyone.'}
          error={errors.consent?.message}
          registration={register('consent')}
        />
      </div>
      <Button type="submit" size="lg" className="mt-5" loading={mutation.isPending}>{formsLive ? 'Send enquiry' : 'Submit demo enquiry'}</Button>
      <p className="mt-2 text-caption text-brown-muted">{mutation.isPending ? 'Checking your enquiry… please do not refresh.' : formsLive ? 'We use these details only to reply to you.' : 'Nothing is sent or stored. Please do not enter real personal details.'}</p>
    </form>
  );
}

const info = [
  { icon: Gift, title: 'Good for', text: 'Festive hampers, wedding favours, corporate gifts, event giveaways and staff recognition.' },
  { icon: Palette, title: 'Customisation', text: 'Tell us about branding, packaging, colours or messages. What is possible depends on the makers and the craft, and would be confirmed in a live quote.' },
  { icon: ListChecks, title: 'Helpful to include', text: 'The approximate quantity, your budget, the date you need it by and where it should be delivered.' },
];

export default function CorporateEnquiryPage() {
  return (
    <InfoPage
      eyebrow="Corporate & bulk"
      title="Corporate & Bulk Orders"
      description="Gifting for teams, events and weddings, made by hand. Tell us what you need."
    >
      {() => (
        <div className="container-page py-10">
          {!formsLive && <DemoNotice title="This enquiry form is a demo" className="mb-8">
            Your details are checked in your browser and then discarded: nothing is sent, no quote is prepared and nobody will reply.
            Please do not enter real company or personal details.
          </DemoNotice>}
          <div className="grid gap-8 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
            <EnquiryForm />
            <aside aria-label="About bulk orders" className="space-y-4 lg:sticky lg:top-28 lg:self-start">
              {info.map(({ icon: Icon, title, text }) => (
                <div key={title} className="flex gap-3 rounded-lg bg-gold-50 p-5">
                  <Icon className="mt-0.5 size-5 shrink-0 text-marigold-text" aria-hidden="true" />
                  <div>
                    <h2 className="text-h4">{title}</h2>
                    <p className="mt-1 text-small text-brown-muted">{text}</p>
                  </div>
                </div>
              ))}
              <p className="text-small text-brown-muted">
                Prices, minimum quantities and lead times for bulk orders are not decided yet. Browse the <Link to="/collections/festive-gifting" className="text-pink underline underline-offset-4">Festive &amp; Gifting edit</Link> or the <Link to="/collections/wedding-favours" className="text-pink underline underline-offset-4">Wedding favours</Link> for ideas, or read the <Link to="/faq" className="text-pink underline underline-offset-4">FAQ</Link>.
              </p>
            </aside>
          </div>
        </div>
      )}
    </InfoPage>
  );
}
