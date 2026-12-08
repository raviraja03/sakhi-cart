import InfoPage from '../../components/info/InfoPage.jsx';
import DemoNotice from '../../components/layout/DemoNotice.jsx';
import { authEnabled } from '../../data/auth/authClient.js';
import { useAdminAuthStore } from '../../features/auth/authStore.js';
import SignInForm from '../../features/auth/SignInForm.jsx';

export default function AdminSignInPage() {
  return (
    <InfoPage noindex eyebrow="Staff only" title="Staff sign in" description="For Sakhi Cart administrators and reviewers.">
      {() => authEnabled ? (
        <SignInForm useStore={useAdminAuthStore} defaultTarget="/admin/sellers" allowCode={false} />
      ) : (
        <div className="container-page py-10"><DemoNotice title="Not available in this demo">This build is not connected to the Sakhi Cart API.</DemoNotice></div>
      )}
    </InfoPage>
  );
}
