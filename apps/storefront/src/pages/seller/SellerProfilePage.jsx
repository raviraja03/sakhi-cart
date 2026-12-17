import { Link } from 'react-router-dom';
import ErrorState from '../../components/ui/ErrorState.jsx';
import { Skeleton } from '../../components/ui/Skeleton.jsx';
import { errorText } from '../../features/auth/helpers.js';
import { SellerPage } from '../../features/catalogue/PortalShell.jsx';
import { useSellerMembership } from '../../features/catalogue/helpers.js';
import BankForm from '../../features/seller/BankForm.jsx';
import CompletionCard from '../../features/seller/CompletionCard.jsx';
import { useApplication, useOptions, useSaveApplication, useSaveBank } from '../../features/seller/sellerApi.js';
import ProfileForm from '../../features/seller/ProfileForm.jsx';
import StoreImages from '../../features/seller/StoreImages.jsx';

// What an approved seller may change. Name, type, legal details, GSTIN, state, district and PIN code are locked because they
// were verified; the server rejects them even if someone edits this list.
const PROFILE_FIELDS = ['contactPerson', 'contactPhone', 'contactEmail', 'addressLine1', 'addressLine2', 'city', 'shortBio', 'businessDescription', 'story', 'memberCount', 'categoryIds'];

function Profile() {
  const membership = useSellerMembership();
  const isOwner = membership?.role === 'OWNER';
  const query = useApplication();
  const options = useOptions();
  const save = useSaveApplication('/seller/profile');
  const saveBank = useSaveBank('/seller/profile/bank');

  if (query.isPending || options.isPending) return <Skeleton className="h-64 rounded-lg" />;
  if (query.isError || options.isError) return <ErrorState title="We could not load your profile" description={errorText(query.error ?? options.error)} onRetry={() => { query.refetch(); options.refetch(); }} />;

  const application = query.data;
  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,3fr)_minmax(0,1.3fr)]">
      <div className="space-y-6">
        <section aria-labelledby="images-title" className="rounded-lg border border-line bg-white p-5 shadow-card md:p-6">
          <h2 id="images-title" className="text-h3">Shop pictures</h2>
          <p className="mt-1 text-small text-brown-muted">
            Customers see these on <Link to={`/sellers/${application.profile.slug}`} className="text-pink underline underline-offset-4">your shop page</Link>.
          </p>
          <div className="mt-4"><StoreImages profile={application.profile} editable /></div>
        </section>
        <section aria-labelledby="profile-title" className="rounded-lg border border-line bg-white p-5 shadow-card md:p-6">
          <h2 id="profile-title" className="text-h3">About your shop</h2>
          <p className="mt-1 text-small text-brown-muted">Your description, story, address and contact details.</p>
          <div className="mt-4">
            <ProfileForm
              profile={application.profile}
              options={options.data}
              editableFields={PROFILE_FIELDS}
              saving={save.isPending}
              onSave={(changes) => save.mutateAsync(changes)}
              submitLabel="Save profile"
              note="Your group name, type, GSTIN, state, district and PIN code were verified when you were approved, so they cannot be changed here. Contact support if one of them must change."
            />
          </div>
        </section>
        {isOwner && (
          <section aria-labelledby="bank-title" className="rounded-lg border border-line bg-white p-5 shadow-card md:p-6">
            <h2 id="bank-title" className="text-h3">Bank details</h2>
            <p className="mt-2 text-small text-brown-muted">Your payouts are sent here. If you change your bank details they are checked again before the next payout.</p>
            <div className="mt-4"><BankForm bank={application.bank} editable saving={saveBank.isPending} onSave={(body) => saveBank.mutateAsync(body)} /></div>
          </section>
        )}
        {isOwner && <p className="text-small"><Link to="/seller/application" className="text-pink underline underline-offset-4">View your application, documents and history</Link></p>}
      </div>
      <aside className="lg:sticky lg:top-28 lg:self-start"><CompletionCard completion={application.completion} /></aside>
    </div>
  );
}

export default function SellerProfilePage() {
  return (
    <SellerPage title="Store profile" description="Your shop pictures, story, address and contact details." permission="seller_profile.manage">
      <Profile />
    </SellerPage>
  );
}
