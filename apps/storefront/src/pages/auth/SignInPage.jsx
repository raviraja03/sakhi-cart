import { Link } from 'react-router-dom';
import InfoPage from '../../components/info/InfoPage.jsx';
import DemoNotice from '../../components/layout/DemoNotice.jsx';
import { authEnabled } from '../../data/auth/authClient.js';
import { useAuthStore } from '../../features/auth/authStore.js';
import SignInForm from '../../features/auth/SignInForm.jsx';

function Unavailable() {
  return (
    <div className="container-page py-10">
      <DemoNotice title="Sign-in is not switched on in this demo">
        This build is not connected to the Sakhi Cart API, so there are no accounts. Your cart, wishlist and demo orders stay in this browser.
        {' '}<Link to="/account" className="text-pink underline underline-offset-4">Go to the demo account page</Link>.
      </DemoNotice>
    </div>
  );
}

export default function SignInPage() {
  return (
    <InfoPage noindex eyebrow="Welcome back" title="Sign in" description="Sign in to see your profile, addresses and orders.">
      {() => (authEnabled ? <SignInForm useStore={useAuthStore} defaultTarget="/account/profile" signUp={{ prompt: 'New here?', to: '/sign-up', label: 'Create an account' }} /> : <Unavailable />)}
    </InfoPage>
  );
}
