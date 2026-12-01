import ErrorState from './ErrorState.jsx';

/**
 * Standard loading / error / empty / success handling for a TanStack Query result, so no section can
 * leave users with a silent failure.
 *
 *   <QueryBoundary query={q} skeleton={<Grid.../>} isEmpty={(d) => d.length === 0} empty={<EmptyState/>}>
 *     {(data) => ...}
 *   </QueryBoundary>
 */
export default function QueryBoundary({ query, skeleton, isEmpty, empty, errorTitle, children }) {
  if (query.isPending) return skeleton ?? null;
  if (query.isError) {
    return (
      <ErrorState
        title={errorTitle ?? 'We could not load this section'}
        description="Something went wrong while loading. Please try again."
        onRetry={() => query.refetch()}
      />
    );
  }
  if (isEmpty?.(query.data)) return empty ?? null;
  return children(query.data);
}
