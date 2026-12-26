import { useState } from 'react';
import { Link } from 'react-router-dom';
import { FormProblem } from '../../components/forms/FormParts.jsx';
import InfoPage from '../../components/info/InfoPage.jsx';
import Button from '../../components/ui/Button.jsx';
import ErrorState from '../../components/ui/ErrorState.jsx';
import { Skeleton } from '../../components/ui/Skeleton.jsx';
import { useSellerAuthStore } from '../../features/auth/authStore.js';
import { errorText } from '../../features/auth/helpers.js';
import RequireAuth from '../../features/auth/RequireAuth.jsx';
import BankForm from '../../features/seller/BankForm.jsx';
import CompletionCard from '../../features/seller/CompletionCard.jsx';
import { completionLabel } from '../../features/seller/joinHelpers.js';
import DocumentsPanel from '../../features/seller/DocumentsPanel.jsx';
import History from '../../features/seller/History.jsx';
import OnboardingGuide from '../../features/seller/OnboardingGuide.jsx';
import ProfileForm from '../../features/seller/ProfileForm.jsx';
import StatusBanner from '../../features/seller/StatusBanner.jsx';
import { useT } from '../../i18n/useT.js';
import {
  downloadOwnDocument, useApplication, useDeleteDocument, useOptions, useSaveApplication, useSaveBank, useSubmitApplication, useUploadDocument,
} from '../../features/seller/sellerApi.js';

const ALL_FIELDS = [
  'displayName', 'legalName', 'sellerType', 'memberCount', 'gstin', 'contactPerson', 'contactPhone', 'contactEmail', 'addressLine1', 'addressLine2',
  'city', 'district', 'state', 'regionId', 'districtId', 'pincode', 'categoryIds', 'shortBio', 'businessDescription', 'story',
];
const STEP_BY_STATUS = { DRAFT: 1, MORE_INFO_REQUIRED: 1, SUBMITTED: 3, UNDER_REVIEW: 3, APPROVED: 4 };

function Section({ id, title, children }) {
  return (
    <section aria-labelledby={id} className="rounded-lg border border-line bg-white p-5 shadow-card md:p-6">
      <h2 id={id} className="text-h3">{title}</h2>
      <div className="mt-4">{children}</div>
    </section>
  );
}

function SubmitPanel({ application }) {
  const t = useT();
  const c = (key, vars) => t(`sellerJoin.completion.${key}`, vars);
  const submit = useSubmitApplication();
  const [confirm, setConfirm] = useState(false);
  const { completion } = application;
  return (
    <Section id="submit-title" title={c('submitTitle')}>
      <FormProblem>{submit.isError ? errorText(submit.error) : ''}</FormProblem>
      {completion.canSubmit ? (
        <p className="text-brown-muted">{c('ready')}</p>
      ) : (
        <p className="text-brown-muted">{c('notReady', { items: completion.items.filter((i) => i.required && !i.done).map((i) => completionLabel(t, i)).join('; ') })}</p>
      )}
      {!confirm ? (
        <Button className="mt-4" size="lg" disabled={!completion.canSubmit} onClick={() => setConfirm(true)}>{c('submit')}</Button>
      ) : (
        <div className="mt-4 flex flex-wrap items-center gap-3" role="group" aria-label={c('confirmGroup')}>
          <span className="text-small font-medium text-brown">{c('confirm')}</span>
          <Button loading={submit.isPending} onClick={() => submit.mutate(undefined, { onSettled: () => setConfirm(false) })}>{c('yes')}</Button>
          <Button variant="ghost" onClick={() => setConfirm(false)}>{c('notYet')}</Button>
        </div>
      )}
    </Section>
  );
}

function Application() {
  const t = useT();
  const signOut = useSellerAuthStore((s) => s.signOut);
  const user = useSellerAuthStore((s) => s.user);
  const query = useApplication();
  const options = useOptions();
  const save = useSaveApplication();
  const saveBank = useSaveBank();
  const upload = useUploadDocument();
  const remove = useDeleteDocument();
  const [busyType, setBusyType] = useState(null);

  if (query.isPending || options.isPending) return <div className="container-page py-10"><Skeleton className="h-64 rounded-lg" /></div>;
  if (query.isError || options.isError) {
    return <div className="container-page py-10"><ErrorState title={t('sellerJoin.application.loadError')} description={errorText(query.error ?? options.error)} onRetry={() => { query.refetch(); options.refetch(); }} /></div>;
  }

  const application = query.data;
  const { editable, applicationStatus: status } = application;
  const step = STEP_BY_STATUS[status] ?? null;

  return (
    <div className="container-page py-10">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <p className="text-brown-muted">{t('sellerJoin.application.signedInAs')} <strong className="text-brown">{user?.fullName}</strong></p>
        <div className="flex gap-3">
          {status === 'APPROVED' && <Button as={Link} to="/seller/profile" variant="secondary">{t('sellerJoin.application.editProfile')}</Button>}
          <Button variant="neutral" onClick={() => signOut()}>{t('sellerJoin.application.signOut')}</Button>
        </div>
      </div>

      <div className="grid gap-8 lg:grid-cols-[minmax(0,3fr)_minmax(0,1.3fr)]">
        <div className="space-y-6">
          <StatusBanner status={status} reason={application.statusReason} />
          {status === 'DRAFT' && !application.completion.canSubmit && <p role="note" className="rounded-md bg-gold-50 p-3 text-small text-brown">{t('sellerJoin.completion.intro')}</p>}
          {editable && <p className="text-small text-brown-muted">{t('sellerJoin.application.savedNote')}</p>}

          <Section id="details-title" title={t('sellerJoin.application.details')}>
            <ProfileForm
              key={application.profile.displayName + status}
              profile={application.profile}
              options={options.data}
              editableFields={editable ? ALL_FIELDS : []}
              saving={save.isPending}
              onSave={(changes) => save.mutateAsync(changes)}
            />
          </Section>

          <Section id="documents-title" title={t('sellerJoin.application.documents')}>
            <DocumentsPanel
              application={application}
              editable={editable}
              uploading={upload.isPending}
              busyType={busyType}
              onUpload={async (args) => { setBusyType(args.documentType); try { await upload.mutateAsync(args); } finally { setBusyType(null); } }}
              onDelete={(id) => remove.mutate(id)}
              onDownload={downloadOwnDocument}
            />
          </Section>

          <Section id="bank-title" title={t('sellerJoin.application.bank')}>
            <BankForm bank={application.bank} editable={editable} saving={saveBank.isPending} onSave={(body) => saveBank.mutateAsync(body)} />
          </Section>

          {editable && <SubmitPanel application={application} />}

          <Section id="history-title" title={t('sellerJoin.application.history')}><History events={application.history} /></Section>
        </div>

        <aside className="space-y-6 lg:sticky lg:top-28 lg:self-start" aria-label={t('sellerJoin.application.aside')}>
          <CompletionCard completion={application.completion} />
          <section aria-labelledby="how-title" className="rounded-lg border border-line bg-white p-5 shadow-card">
            <h2 id="how-title" className="text-h3">{t('sellerJoin.application.howTitle')}</h2>
            <OnboardingGuide className="mt-4 space-y-4" current={step} />
          </section>
        </aside>
      </div>
    </div>
  );
}

export default function SellerApplicationPage() {
  const t = useT();
  return (
    <InfoPage noindex eyebrow={t('sellerJoin.application.eyebrow')} title={t('sellerJoin.application.title')} description={t('sellerJoin.application.description')}>
      {() => <RequireAuth useStore={useSellerAuthStore} signInPath="/seller/sign-in"><Application /></RequireAuth>}
    </InfoPage>
  );
}
