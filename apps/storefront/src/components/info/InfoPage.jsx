import PageHeader from '../layout/PageHeader.jsx';
import PageMeta from '../layout/PageMeta.jsx';
import ErrorState from '../ui/ErrorState.jsx';
import ResourceNotFound from '../ui/ResourceNotFound.jsx';
import { Skeleton, TextSkeleton } from '../ui/Skeleton.jsx';
import { useT } from '../../i18n/useT.js';

/**
 * Shared frame for informational pages: page title, breadcrumbs and a query-driven body with proper loading,
 * error and not-found states. The header renders immediately (it is static), so the page never flashes blank.
 * `children` is a render function that receives the loaded data and owns its own layout.
 */
/** For pages with no data of their own (a form, for example): behaves as an already-loaded query. */
const LOADED = { isPending: false, isError: false, data: null };

export default function InfoPage({ title, eyebrow, description, crumbs, query = LOADED, notFoundWhat, notFoundTo = '/', metaDescription, noindex, children }) {
  const t = useT();
  const header = (
    <PageHeader
      eyebrow={eyebrow}
      title={title}
      description={description}
      breadcrumbs={[{ label: t('nav.home'), to: '/' }, ...(crumbs ?? []), { label: title }]}
    />
  );

  if (query.isError && query.error?.status === 404 && notFoundWhat) return <ResourceNotFound what={notFoundWhat} backTo={notFoundTo} />;

  let body;
  if (query.isPending) {
    body = (
      <div className="container-page py-10" aria-busy="true">
        <span className="sr-only" role="status">{t('account.info.loading')}</span>
        <Skeleton className="mb-6 h-40 rounded-lg" />
        <TextSkeleton lines={6} />
      </div>
    );
  } else if (query.isError) {
    body = (
      <div className="container-page py-10">
        <ErrorState title={t('account.info.loadError')} description={t('account.info.loadErrorBody')} onRetry={() => query.refetch()} />
      </div>
    );
  } else {
    body = children(query.data);
  }

  return (
    <>
      <PageMeta title={title} description={metaDescription ?? description} noindex={noindex} />
      {header}
      {body}
    </>
  );
}
