import { Link } from 'react-router-dom';
import { Compass } from 'lucide-react';
import Button from '../components/ui/Button.jsx';
import EmptyState from '../components/ui/EmptyState.jsx';
import PageMeta from '../components/layout/PageMeta.jsx';
import { useT } from '../i18n/useT.js';

export default function NotFoundPage() {
  const t = useT();
  return (
    <section className="container-page py-section-sm">
      <PageMeta title={t('shell.notFoundPage.title')} noindex />
      <EmptyState
        className="py-16"
        icon={Compass}
        title={t('shell.notFoundPage.heading')}
        description={t('shell.notFoundPage.body')}
        action={
          <>
            <Button as={Link} to="/">{t('common.goHome')}</Button>
            <Button as={Link} to="/shop" variant="secondary">{t('common.browseShop')}</Button>
          </>
        }
      />
    </section>
  );
}
