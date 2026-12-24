import { Link } from 'react-router-dom';
import InfoPage from '../../components/info/InfoPage.jsx';
import DemoNotice from '../../components/layout/DemoNotice.jsx';
import { authEnabled } from '../../data/auth/authClient.js';
import { useAuthStore } from '../../features/auth/authStore.js';
import SignInForm from '../../features/auth/SignInForm.jsx';
import { useT } from '../../i18n/useT.js';

function Unavailable() {
  const t = useT();
  return (
    <div className="container-page py-10">
      <DemoNotice title={t('account.signIn.offTitle')}>
        {t('account.signIn.offBody')}
        {' '}<Link to="/account" className="text-pink underline underline-offset-4">{t('account.signIn.offLink')}</Link>.
      </DemoNotice>
    </div>
  );
}

export default function SignInPage() {
  const t = useT();
  return (
    <InfoPage noindex eyebrow={t('account.signIn.eyebrow')} title={t('account.signIn.title')} description={t('account.signIn.description')}>
      {() => (authEnabled ? <SignInForm useStore={useAuthStore} defaultTarget="/account/profile" signUp={{ prompt: t('account.signIn.newHere'), to: '/sign-up', label: t('account.signIn.create') }} /> : <Unavailable />)}
    </InfoPage>
  );
}
