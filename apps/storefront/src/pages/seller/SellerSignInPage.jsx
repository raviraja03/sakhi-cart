import { Link } from 'react-router-dom';
import InfoPage from '../../components/info/InfoPage.jsx';
import DemoNotice from '../../components/layout/DemoNotice.jsx';
import { authEnabled } from '../../data/auth/authClient.js';
import { useSellerAuthStore } from '../../features/auth/authStore.js';
import SignInForm from '../../features/auth/SignInForm.jsx';

export default function SellerSignInPage() {
  return (
    <InfoPage noindex eyebrow="Seller portal" title="Seller sign in" description="Check your application, upload documents or manage your seller profile.">
      {() => authEnabled ? (
        <SignInForm useStore={useSellerAuthStore} defaultTarget="/seller/application" signUp={{ prompt: 'Want to sell with us?', to: '/seller/sign-up', label: 'Start an application' }} />
      ) : (
        <div className="container-page py-10">
          <DemoNotice title="The seller portal is not switched on in this demo">
            This build is not connected to the Sakhi Cart API. <Link to="/become-a-seller" className="text-pink underline underline-offset-4">Read how selling works</Link>.
          </DemoNotice>
        </div>
      )}
    </InfoPage>
  );
}
