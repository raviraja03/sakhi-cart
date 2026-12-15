import { Link } from 'react-router-dom';
import InfoPage from '../components/info/InfoPage.jsx';
import Button from '../components/ui/Button.jsx';

const adminUrl = (import.meta.env.VITE_ADMIN_URL || '').replace(/\/+$/, '');

/** Staff tools are a separate application (apps/admin), so none of their code ships to customers. */
export default function AdminMovedPage() {
  return (
    <InfoPage noindex eyebrow="Staff only" title="The admin panel has moved" description="Staff tools are now a separate application.">
      {() => (
        <div className="container-page py-10">
          {adminUrl
            ? <Button as="a" href={adminUrl}>Open the admin panel</Button>
            : <p className="text-brown-muted">Ask your administrator for the admin panel’s address. <Link to="/" className="text-pink underline underline-offset-4">Back to the shop</Link></p>}
        </div>
      )}
    </InfoPage>
  );
}
