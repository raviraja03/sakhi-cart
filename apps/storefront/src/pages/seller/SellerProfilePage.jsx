import { Link } from 'react-router-dom';
import InfoPage from '../../components/info/InfoPage.jsx';
import DemoNotice from '../../components/layout/DemoNotice.jsx';
import ErrorState from '../../components/ui/ErrorState.jsx';
import { Skeleton } from '../../components/ui/Skeleton.jsx';
import { useSellerAuthStore } from '../../features/auth/authStore.js';
import { errorText } from '../../features/auth/helpers.js';
import RequireAuth from '../../features/auth/RequireAuth.jsx';
import BankForm from '../../features/seller/BankForm.jsx';
import CompletionCard from '../../features/seller/CompletionCard.jsx';
import { useApplication, useOptions, useSaveApplication, useSaveBank } from '../../features/seller/sellerApi.js';
import ProfileForm from '../../features/seller/ProfileForm.jsx';

// What an approved seller may change. Name, type, legal details, GSTIN, state, district and PIN code are locked because they
// were verified; the server rejects them even if someone edits this list.
const PROFILE_FIELDS = ['contactPerson', 'contactPhone', 'contactEmail', 'addressLine1', 'addressLine2', 'city', 'shortBio', 'businessDescription', 'story', 'memberCount', 'categoryIds'];

function Profile() {
  const user = useSellerAuthStore((s) => s.user);
  const membership = user?.sellers?.[0];
  const canEdit = Boolean(membership?.permissions?.includes('seller_profile.manage'));
  const isOwner = membership?.role === 'OWNER';
  const active = membership?.status === 'ACTIVE';
  const query = useApplication();
  const options = useOptions();
  const save = useSaveApplication('/seller/profile');
  const saveBank = useSaveBank('/seller/profile/bank');

  if (!active) {
    return <div className="container-page py-10"><DemoNotice title="Your seller account is not active yet">You can edit your profile after your application is approved. <Link to="/seller/application" className="text-pink underline underline-offset-4">See your application</Link>.</DemoNotice></div>;
  }
  if (query.isPending || options.isPending) return <div className="container-page py-10"><Skeleton className="h-64 rounded-lg" /></div>;
  if (query.isError || options.isError) return <div className="container-page py-10"><ErrorState title="We could not load your profile" description={errorText(query.error ?? options.error)} onRetry={() => { query.refetch(); options.refetch(); }} /></div>;

  const application = query.data;
  return (
    <div className="container-page grid gap-8 py-10 lg:grid-cols-[minmax(0,3fr)_minmax(0,1.3fr)]">
      <div className="space-y-6">
        {!canEdit && <DemoNotice title="View only">Your role does not include permission to edit the profile. Ask the account owner.</DemoNotice>}
        <section aria-labelledby="profile-title" className="rounded-lg border border-line bg-white p-5 shadow-card md:p-6">
          <h2 id="profile-title" className="text-h3">Seller profile</h2>
          <div className="mt-4">
            <ProfileForm
              profile={application.profile}
              options={options.data}
              editableFields={canEdit ? PROFILE_FIELDS : []}
              saving={save.isPending}
              onSave={(changes) => save.mutateAsync(changes)}
              submitLabel="Save profile"
              note="Your group name, type, GSTIN, state, district and PIN code were verified when you were approved, so they cannot be changed here. Contact support if one of them must change."
            />
          </div>
        </section>
        {isOwner && canEdit && (
          <section aria-labelledby="bank-title" className="rounded-lg border border-line bg-white p-5 shadow-card md:p-6">
            <h2 id="bank-title" className="text-h3">Bank details</h2>
            <p className="mt-2 text-small text-brown-muted">If you change your bank details they are checked again before the next payout.</p>
            <div className="mt-4"><BankForm bank={application.bank} editable saving={saveBank.isPending} onSave={(body) => saveBank.mutateAsync(body)} /></div>
          </section>
        )}
        <p className="text-small"><Link to="/seller/application" className="text-pink underline underline-offset-4">View your application, documents and history</Link></p>
      </div>
      <aside className="lg:sticky lg:top-28 lg:self-start"><CompletionCard completion={application.completion} /></aside>
    </div>
  );
}

export default function SellerProfilePage() {
  return (
    <InfoPage noindex eyebrow="Seller portal" title="Seller profile" description="Keep your details and story up to date.">
      {() => <RequireAuth useStore={useSellerAuthStore} signInPath="/seller/sign-in"><Profile /></RequireAuth>}
    </InfoPage>
  );
}
