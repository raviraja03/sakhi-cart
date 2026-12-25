import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { catalogueSource } from '../../data/api/catalog.js';
import { filtersToApi } from '../../features/catalog/params.js';
import { useCatalogParams } from '../../features/catalog/useCatalogParams.js';
import { useProducts } from '../../hooks/queries.js';
import ShopProductCard from '../product/ShopProductCard.jsx';
import Button from '../ui/Button.jsx';
import Drawer from '../ui/Drawer.jsx';
import ErrorState from '../ui/ErrorState.jsx';
import Pagination from '../ui/Pagination.jsx';
import { ProductCardSkeleton } from '../ui/Skeleton.jsx';
import ActiveFilters from './ActiveFilters.jsx';
import FilterPanel from './FilterPanel.jsx';
import NoResults from './NoResults.jsx';
import ResultsToolbar from './ResultsToolbar.jsx';
import { useT } from '../../i18n/useT.js';

const GRID = 'grid grid-cols-2 gap-x-3 gap-y-6 sm:gap-y-8 md:grid-cols-3 md:gap-x-5';

export function ProductGridSkeleton({ count = 12 }) {
  const t = useT();
  return (
    <ul className={GRID} aria-label={t('catalog.loadingProducts')} aria-busy="true">
      {Array.from({ length: count }, (_, i) => <li key={i}><ProductCardSkeleton /></li>)}
    </ul>
  );
}

/**
 * The shared catalogue experience: sidebar filters (drawer on mobile), sort, active-filter chips, count,
 * product grid with loading / error / empty states, and pagination. All state lives in the URL.
 *
 *  scope      fixed filters of the page, e.g. { category: 'home-decor' } or { seller: 'x' } (not removable)
 *  collection slug of a curated collection (adds its rule as scope)
 *  hide       filter groups that make no sense here, e.g. ['category'] on a category page
 */
export default function CatalogListing({ scope, collection, hide = [], pageSize = 12 }) {
  const t = useT();
  const navigate = useNavigate();
  const params = useCatalogParams();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const gridTop = useRef(null);
  const firstRender = useRef(true);

  const apiParams = useMemo(
    () => ({ q: params.q || undefined, scope, collection, sort: params.sort, page: params.page, pageSize, ...filtersToApi(params.filters) }),
    [params.q, params.sort, params.page, params.filters, scope, collection, pageSize],
  );
  const query = useProducts(apiParams);
  const data = query.data;

  // Bring the top of the results into view when the page changes (but not on first load).
  useEffect(() => {
    if (firstRender.current) { firstRender.current = false; return; }
    gridTop.current?.scrollIntoView({ block: 'start' });
  }, [params.page]);

  const filterHandlers = {
    onToggle: params.toggle,
    onPrice: params.setPrice,
    onInStock: params.setInStock,
  };
  const hasFilters = params.activeCount > 0;
  const refreshing = query.isFetching && !query.isPending;

  const panel = (idPrefix) => (
    <FilterPanel facets={data?.facets} filters={params.filters} hide={hide} idPrefix={idPrefix} {...filterHandlers} />
  );

  return (
    <div className="container-page grid gap-10 py-8 lg:grid-cols-[16.5rem_minmax(0,1fr)] lg:py-10">
      <aside aria-label={t('catalog.filters')} className="hidden lg:block">
        <div className="sticky top-44 max-h-[calc(100dvh-12rem)] overflow-y-auto pr-2">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-h4">{t('catalog.filters')}</h2>
            {hasFilters && (
              <button type="button" onClick={params.clearAll} className="rounded text-small font-medium text-pink underline underline-offset-4 hover:text-pink-600">
                {t('catalog.clearAllCount', { count: params.activeCount })}
              </button>
            )}
          </div>
          {panel('side')}
        </div>
      </aside>

      <div className="min-w-0">
        <div ref={gridTop} className="scroll-mt-44 space-y-4">
          <ResultsToolbar
            page={data?.page ?? params.page}
            pageSize={data?.pageSize ?? pageSize}
            total={data?.total ?? 0}
            sort={data?.sort ?? params.sort ?? (params.q ? 'relevance' : 'popularity')}
            hasQuery={!!params.q}
            activeCount={params.activeCount}
            busy={refreshing}
            onSort={params.setSort}
            onOpenFilters={() => setDrawerOpen(true)}
          />
          <ActiveFilters filters={params.filters} facets={data?.facets} onClearAll={params.clearAll} {...filterHandlers} />
        </div>

        <div className="mt-6" aria-busy={refreshing || undefined}>
          {query.isPending ? (
            <ProductGridSkeleton count={pageSize} />
          ) : query.isError ? (
            <ErrorState title={t('catalog.loadError')} onRetry={() => query.refetch()} />
          ) : data.total === 0 ? (
            <NoResults
              query={params.q}
              didYouMean={data.didYouMean}
              hasFilters={hasFilters}
              onClearAll={params.clearAll}
              onSuggestion={(s) => navigate(`/search?q=${encodeURIComponent(s)}`)}
            />
          ) : (
            <>
              <ul className={`${GRID} transition-opacity duration-200 ${refreshing ? 'opacity-60' : ''}`}>
                {data.items.map((p, i) => <li key={p.id}><ShopProductCard product={p} priority={i < 3 && params.page === 1} /></li>)}
              </ul>
              <Pagination className="mt-10" page={data.page} pageCount={data.pageCount} onChange={params.setPage} />
              {catalogueSource === 'demo' && <p className="mt-6 text-center text-caption text-brown-muted">{t('catalog.demoNote')}</p>}
            </>
          )}
        </div>
      </div>

      {/* Below lg the filters open in a bottom sheet (thumb reach). Choices apply at once, as in the sidebar; the footer
          button shows the result count and closes the sheet. */}
      <Drawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        side="bottom"
        title={hasFilters ? t('catalog.filtersCount', { count: params.activeCount }) : t('catalog.filters')}
        footer={
          <div className="grid grid-cols-[auto_1fr] gap-2">
            <Button variant="ghost" onClick={params.clearAll} disabled={!hasFilters}>{t('common.clearAll')}</Button>
            <Button onClick={() => setDrawerOpen(false)}>{t('catalog.showProducts', { count: data?.total ?? 0 })}</Button>
          </div>
        }
      >
        {panel('drawer')}
      </Drawer>
    </div>
  );
}
