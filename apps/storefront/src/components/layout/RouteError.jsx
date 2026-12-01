import { Link, isRouteErrorResponse, useRouteError } from 'react-router-dom';
import { RefreshCw } from 'lucide-react';
import Button from '../ui/Button.jsx';
import EmptyState from '../ui/EmptyState.jsx';
import PageMeta from './PageMeta.jsx';
import NotFoundPage from '../../pages/NotFoundPage.jsx';
import { isStaleChunkError } from '../../lib/errors.js';

function ErrorLayout({ title, description, reload = true }) {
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
            {reload && <Button onClick={() => window.location.reload()} leftIcon={RefreshCw}>Reload the page</Button>}
            <Button as={Link} to="/" variant="secondary">Go to home</Button>
          </>
        }
      />
    </section>
  );
}

/** Shown inside the site layout (header and footer stay) when a page fails to load or render. */
export default function RouteError() {
  const error = useRouteError();
  if (isRouteErrorResponse(error) && error.status === 404) return <NotFoundPage />;
  // Logged for diagnosis; the visitor sees only a friendly message, never a stack trace.
  console.error(error);
  if (isStaleChunkError(error)) {
    return <ErrorLayout title="A new version is available" description="The site was updated while this page was open. Reload to continue." />;
  }
  return <ErrorLayout title="This page could not be shown" description="Something went wrong on our side. Nothing you did caused it. Please reload, or go back to the home page." />;
}

/** Last resort, used only if the layout itself fails: no dependency on the layout, router context or data. */
export function RootError() {
  const error = useRouteError();
  console.error(error);
  return (
    <main style={{ fontFamily: 'Poppins, system-ui, sans-serif', maxWidth: 520, margin: '15vh auto', padding: 24, textAlign: 'center', color: '#542817' }}>
      <h1 style={{ fontSize: 24 }}>Sakhi Cart could not load</h1>
      <p>{isStaleChunkError(error) ? 'The site was updated while this page was open. Please reload.' : 'Something went wrong. Please reload the page.'}</p>
      <p><button type="button" onClick={() => window.location.reload()} style={{ padding: '10px 20px', fontSize: 16, borderRadius: 6, border: 0, background: '#C81050', color: '#fff', cursor: 'pointer' }}>Reload</button></p>
    </main>
  );
}
