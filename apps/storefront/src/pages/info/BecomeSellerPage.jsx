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

function InterestForm() {
  const { form, onSubmit, mutation, result, problem, startAgain } = useDemoForm({
    schema: sellerInterestSchema, defaults: sellerInterestDefaults, submit: submitSellerInterest,
  });
  const { register, formState: { errors }, getValues } = form;

  if (result) {
    const v = getValues();
    return (
      <DemoSuccess
        title="Demo interest form recorded"
        result={result}
        onAgain={startAgain}
        againLabel="Start another form"
        rows={[
          ['Name', v.fullName], ['Group or business', v.groupName],
          ['Type', SELLER_GROUP_TYPES.find((g) => g.value === v.groupType)?.label], ['State', v.state], ['What you make', v.craft],
        ]}
      >
        <p className="mt-5 text-small text-brown-muted">No application was started and nobody will contact you. In the live marketplace, applications are reviewed before a seller goes live, and the steps will be described in the <Link to="/seller-agreement" className="text-pink underline underline-offset-4">Seller Agreement</Link>.</p>
      </DemoSuccess>
    );
  }

  return (
    <form onSubmit={onSubmit} noValidate aria-label="Seller interest form" className="rounded-lg border border-line bg-white p-5 shadow-card md:p-7">
      <FormProblem>{problem}</FormProblem>
      <div className="grid gap-5 sm:grid-cols-2">
        <FormField label="Your name" required error={errors.fullName?.message}>
          {(f) => <Input autoComplete="name" {...f} {...register('fullName')} />}
        </FormField>
        <FormField label="Mobile number" required error={errors.phone?.message} hint="10-digit Indian mobile number">
          {(f) => <Input type="tel" inputMode="numeric" autoComplete="tel-national" maxLength={10} {...f} {...register('phone')} />}
        </FormField>
        <FormField label="Email address" required error={errors.email?.message} className="sm:col-span-2">
          {(f) => <Input type="email" autoComplete="email" {...f} {...register('email')} />}
        </FormField>
        <FormField label="Group or business name" required error={errors.groupName?.message} className="sm:col-span-2">
          {(f) => <Input {...f} {...register('groupName')} />}
        </FormField>
        <FormField label="Type" required error={errors.groupType?.message}>
          {(f) => (
            <Select {...f} {...register('groupType')}>
              <option value="">Choose one</option>
              {SELLER_GROUP_TYPES.map((g) => <option key={g.value} value={g.value}>{g.label}</option>)}
            </Select>
          )}
        </FormField>
        <FormField label="State" required error={errors.state?.message}>
          {(f) => (
            <Select autoComplete="address-level1" {...f} {...register('state')}>
              <option value="">Choose your state</option>
              {indianStates.map((s) => <option key={s} value={s}>{s}</option>)}
            </Select>
          )}
        </FormField>
        <FormField label="What do you make or sell?" required error={errors.craft?.message} hint="For example handloom sarees, millet snacks, cane baskets" className="sm:col-span-2">
          {(f) => <Input {...f} {...register('craft')} />}
        </FormField>
        <FormField label="Tell us about your work (optional)" error={errors.about?.message} hint="Up to 600 characters" className="sm:col-span-2">
          {(f) => <Textarea rows={4} {...f} {...register('about')} />}
        </FormField>
      </div>
      <div className="mt-5">
        <ConsentField
          id="seller-consent"
          label="I understand this is a demo: nothing will be sent and no application is started."
          error={errors.consent?.message}
          registration={register('consent')}
        />
      </div>
      <Button type="submit" size="lg" className="mt-5" loading={mutation.isPending}>Submit demo interest form</Button>
      <p className="mt-2 text-caption text-brown-muted">{mutation.isPending ? 'Checking your details… please do not refresh.' : 'Nothing is sent or stored. Please do not enter real personal details.'}</p>
    </form>
  );
}

const WHO = [
  'Self Help Groups (SHGs) and their federations',
  'Artisans and artisan collectives, including ODOP and GI-tagged crafts',
  'Women-led cooperatives and producer groups',
  'Home-based women entrepreneurs who make or process products by hand',
];
const DOCS = [
  ['Identity proof of the contact person', 'Aadhaar (masked), voter ID, passport or driving licence'],
  ['Address proof of your group or enterprise', 'Utility bill, bank statement or rent agreement'],
  ['SHGs: SHG registration or NRLM / state mission certificate', 'Cooperatives: registration certificate'],
  ['Bank proof, if you add bank details', 'Cancelled cheque or passbook first page'],
  ['Optional: GST certificate, PAN, ODOP or GI certificate', 'Only if you have them'],
];

function LiveApplication() {
  return (
    <div className="container-page py-10">
      <div className="grid gap-8 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="space-y-8">
          <section aria-labelledby="who-title" className="rounded-lg border border-line bg-white p-5 shadow-card md:p-7">
            <h2 id="who-title" className="text-h3">Who can apply</h2>
            <ul className="mt-3 space-y-2">{WHO.map((t) => <li key={t} className="flex items-start gap-2"><Check className="mt-1 size-4 shrink-0 text-leaf" aria-hidden="true" />{t}</li>)}</ul>
          </section>
          <section aria-labelledby="docs-title" className="rounded-lg border border-line bg-white p-5 shadow-card md:p-7">
            <h2 id="docs-title" className="text-h3">What to keep ready</h2>
            <p className="mt-2 text-small text-brown-muted">Photos and PDFs are fine, up to 5 MB each. Your documents are stored privately and only our reviewers can open them. The final list may change.</p>
            <ul className="mt-3 space-y-3 text-small">{DOCS.map(([t, d]) => <li key={t}><span className="font-medium text-brown">{t}</span><span className="block text-brown-muted">{d}</span></li>)}</ul>
          </section>
          <section aria-labelledby="after-title" className="rounded-lg border border-line bg-white p-5 shadow-card md:p-7">
            <h2 id="after-title" className="text-h3">Good to know</h2>
            <ul className="mt-3 list-disc space-y-2 pl-5 text-small text-brown-muted">
              <li>A person reads every application. Nothing is approved automatically.</li>
              <li>You can save your application and finish it later. Nothing is sent until you submit.</li>
              <li>If something is missing, we tell you exactly what, and you can fix it and submit again.</li>
              <li>Commission, payout timing and shipping arrangements are not final and are not promised here. They will be in the <Link to="/seller-agreement" className="text-pink underline underline-offset-4">Seller Agreement</Link>.</li>
            </ul>
          </section>
        </div>
        <aside aria-labelledby="steps-title" className="space-y-6 lg:sticky lg:top-28 lg:self-start">
          <div className="rounded-lg border border-line bg-white p-5 shadow-card">
            <h2 id="steps-title" className="text-h3">How it works</h2>
            <OnboardingGuide className="mt-4 space-y-4" />
          </div>
          <div className="flex flex-wrap gap-3">
            <Button as={Link} to="/seller/sign-up" size="lg">Start your application</Button>
            <Button as={Link} to="/seller/sign-in" size="lg" variant="secondary">Already applied? Sign in</Button>
          </div>
        </aside>
      </div>
    </div>
  );
}

const steps = [
  { title: 'Tell us about your group', text: 'Share who you are and what you make.' },
  { title: 'Verification', text: 'Applications are reviewed and documents checked. The exact requirements are not final.' },
  { title: 'List your products', text: 'Add products with photographs and your story. Products are reviewed before they go live.' },
  { title: 'Reach customers', text: 'Your storefront appears under your own name, with your craft and region.' },
];

export default function BecomeSellerPage() {
  return (
    <InfoPage
      eyebrow="Sell with us"
      title="Become a Seller"
      description="For women entrepreneurs, Self Help Groups, cooperatives and artisan collectives."
    >
      {() => authEnabled ? <LiveApplication /> : (
        <div className="container-page py-10">
          <DemoNotice title="This is a demo form: seller sign-up is not open" className="mb-8">
            Nothing you enter is sent or saved. Commission, payouts and fulfilment are not decided yet, so none is described here.
          </DemoNotice>
          <div className="grid gap-8 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
            <InterestForm />
            <aside aria-labelledby="steps-title" className="lg:sticky lg:top-28 lg:self-start">
              <h2 id="steps-title" className="text-h3">How selling is intended to work</h2>
              <ol className="mt-4 space-y-4">
                {steps.map((s, i) => (
                  <li key={s.title} className="flex gap-3">
                    <span className="grid size-8 shrink-0 place-items-center rounded-full bg-leaf text-small font-semibold text-white" aria-hidden="true">{i + 1}</span>
                    <div>
                      <h3 className="text-h4">{s.title}</h3>
                      <p className="mt-0.5 text-small text-brown-muted">{s.text}</p>
                    </div>
                  </li>
                ))}
              </ol>
              <ul className="mt-6 space-y-2 rounded-lg bg-gold-50 p-5 text-small text-brown">
                {['Your own storefront, story and craft page', 'Provenance labels shown only when verified', 'Product photographs and stories published with your consent'].map((t) => (
                  <li key={t} className="flex items-start gap-2"><Check className="mt-0.5 size-4 shrink-0 text-leaf" aria-hidden="true" />{t}</li>
                ))}
              </ul>
              <p className="mt-4 text-small text-brown-muted">Read the draft <Link to="/seller-agreement" className="text-pink underline underline-offset-4">Seller Agreement</Link> outline or see <Link to="/meet-our-sakhis" className="text-pink underline underline-offset-4">sample seller profiles</Link>.</p>
            </aside>
          </div>
        </div>
      )}
    </InfoPage>
  );
}
