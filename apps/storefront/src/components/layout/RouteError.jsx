import { Link, isRouteErrorResponse, useRouteError } from 'react-router-dom';
import { RefreshCw } from 'lucide-react';
import Button from '../ui/Button.jsx';
import EmptyState from '../ui/EmptyState.jsx';
import PageMeta from './PageMeta.jsx';
import NotFoundPage from '../../pages/NotFoundPage.jsx';
import { isStaleChunkError } from '../../lib/errors.js';
import { useT } from '../../i18n/useT.js';

function ErrorLayout({ title, description, reload = true }) {
  const t = useT();
  return (
    <section className="container-page py-section-sm">
      <PageMeta title={title} noindex />
      <EmptyState
        className="py-12"
        icon={RefreshCw}
        title={title}
        description={description}
        action={
          <>
            {reload && <Button onClick={() => window.location.reload()} leftIcon={RefreshCw}>{t('shell.routeError.reload')}</Button>}
            <Button as={Link} to="/" variant="secondary">{t('common.goHome')}</Button>
          </>
        }
      />
    </section>
  );
}

/** Shown inside the site layout (header and footer stay) when a page fails to load or render. */
export default function RouteError() {
  const t = useT();
  const error = useRouteError();
  if (isRouteErrorResponse(error) && error.status === 404) return <NotFoundPage />;
  // Logged for diagnosis; the visitor sees only a friendly message, never a stack trace.
  console.error(error);
  if (isStaleChunkError(error)) {
    return <ErrorLayout title={t('shell.routeError.staleTitle')} description={t('shell.routeError.staleBody')} />;
  }
  return <ErrorLayout title={t('shell.routeError.failTitle')} description={t('shell.routeError.failBody')} />;
}

/** Last resort, used only if the layout itself fails: no dependency on the layout, router context or data. */
export function RootError() {
  const t = useT();
  const error = useRouteError();
  console.error(error);
  return (
    <main style={{ fontFamily: 'Poppins, system-ui, sans-serif', maxWidth: 520, margin: '15vh auto', padding: 24, textAlign: 'center', color: '#542817' }}>
      <h1 style={{ fontSize: 24 }}>{t('shell.routeError.rootTitle')}</h1>
      <p>{isStaleChunkError(error) ? t('shell.routeError.rootStale') : t('shell.routeError.rootFail')}</p>
      <p><button type="button" onClick={() => window.location.reload()} style={{ padding: '10px 20px', fontSize: 16, borderRadius: 6, border: 0, background: '#C81050', color: '#fff', cursor: 'pointer' }}>{t('shell.routeError.rootReload')}</button></p>
    </main>
  );
}
