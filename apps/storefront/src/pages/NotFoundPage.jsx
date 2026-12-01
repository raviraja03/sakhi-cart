import { Link } from 'react-router-dom';
import { Compass } from 'lucide-react';
import Button from '../components/ui/Button.jsx';
import EmptyState from '../components/ui/EmptyState.jsx';
import PageMeta from '../components/layout/PageMeta.jsx';

export default function NotFoundPage() {
  return (
    <section className="container-page py-section-sm">
      <PageMeta title="Page not found" noindex />
      <EmptyState
        className="py-16"
        icon={Compass}
        title="We couldn't find that page"
        description="The link may be broken or the page may have moved. Let's get you back to something beautiful."
        action={
          <>
            <Button as={Link} to="/">Go to home</Button>
            <Button as={Link} to="/shop" variant="secondary">Browse the shop</Button>
          </>
        }
      />
    </section>
  );
}
