import { Link } from 'react-router-dom';
import InfoPage from '../../components/info/InfoPage.jsx';
import DemoNotice from '../../components/layout/DemoNotice.jsx';
import { authEnabled } from '../../data/auth/authClient.js';
import { useSellerAuthStore } from '../../features/auth/authStore.js';
import SignInForm from '../../features/auth/SignInForm.jsx';
import { signInError } from '../../features/seller/joinHelpers.js';
import { useT } from '../../i18n/useT.js';

/**
 * The seller sign-in card (password or one-time code), in the visitor's language like seller sign-up (Phase 7.2, D-06).
 * Sign-in itself is the shared SignInForm with the seller auth store: only the wording is the seller portal's own.
 */
export function SellerSignIn() {
  const t = useT();
  return (
    <SignInForm
      useStore={useSellerAuthStore}
      defaultTarget="/seller"
      formatError={(error) => signInError(t, error)}
      signUp={{ prompt: t('sellerJoin.signIn.signUpPrompt'), to: '/seller/sign-up', label: t('sellerJoin.signIn.signUpLink') }}
    />
  );
}

export default function SellerSignInPage() {
  const t = useT();
  return (
    <InfoPage noindex eyebrow={t('sellerJoin.signIn.eyebrow')} title={t('sellerJoin.signIn.title')} description={t('sellerJoin.signIn.description')}>
      {() => authEnabled ? (
        <SellerSignIn />
      ) : (
        <div className="container-page py-10">
          <DemoNotice title={t('sellerJoin.signIn.demoTitle')}>
            {t.rich('sellerJoin.signIn.demoBody', { link: (s) => <Link to="/become-a-seller" className="text-pink underline underline-offset-4">{s}</Link> })}
          </DemoNotice>
        </div>
      )}
    </InfoPage>
  );
}
