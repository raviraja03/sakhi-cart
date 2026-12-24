import ErrorState from './ErrorState.jsx';
import { useT } from '../../i18n/useT.js';

/**
 * Standard loading / error / empty / success handling for a TanStack Query result, so no section can
 * leave users with a silent failure.
 *
 *   <QueryBoundary query={q} skeleton={<Grid.../>} isEmpty={(d) => d.length === 0} empty={<EmptyState/>}>
 *     {(data) => ...}
 *   </QueryBoundary>
 */
export default function QueryBoundary({ query, skeleton, isEmpty, empty, errorTitle, children }) {
  const t = useT();
  if (query.isPending) return skeleton ?? null;
  if (query.isError) {
    return (
      <ErrorState
        title={errorTitle ?? t('common.error.section')}
        description={t('common.error.sectionBody')}
        onRetry={() => query.refetch()}
      />
    );
  }
  if (isEmpty?.(query.data)) return empty ?? null;
  return children(query.data);
}
