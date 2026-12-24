import { useRecentStore } from '../../../features/recent/recentStore.js';
import { useProductsByIds, useRelatedProducts } from '../../../hooks/queries.js';
import SectionHeading from '../../layout/SectionHeading.jsx';
import ProductRail from '../ProductRail.jsx';
import QueryBoundary from '../../ui/QueryBoundary.jsx';
import { Skeleton } from '../../ui/Skeleton.jsx';
import { useT } from '../../../i18n/useT.js';

const railSkeleton = (
  <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
    {Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="aspect-[4/5] rounded-lg" />)}
  </div>
);

/** Related products: same category, craft or seller. Hidden entirely when there are none. */
export function RelatedProducts({ slug }) {
  const t = useT();
  const query = useRelatedProducts(slug);
  if (query.isSuccess && query.data.length === 0) return null;
  return (
    <section aria-labelledby="related-title" className="container-page pt-section-sm">
      <SectionHeading id="related-title" title={t('product.related.title')} description={t('product.related.body')} />
      <QueryBoundary query={query} errorTitle={t('common.loadError.related')} skeleton={railSkeleton}>
        {(items) => <ProductRail label={t('product.related.label')} products={items} />}
      </QueryBoundary>
    </section>
  );
}

/** Products this visitor opened recently (stored only in this browser). Excludes the current product. */
export function RecentlyViewed({ currentId }) {
  const t = useT();
  const ids = useRecentStore((s) => s.ids);
  const others = ids.filter((id) => id !== currentId).slice(0, 8);
  const query = useProductsByIds(others);
  if (others.length === 0 || (query.isSuccess && query.data.length === 0)) return null;
  return (
    <section aria-labelledby="recent-title" className="container-page pt-section-sm">
      <SectionHeading id="recent-title" title={t('product.recent.title')} description={t('product.recent.body')} />
      <QueryBoundary query={query} errorTitle={t('common.loadError.recentlyViewed')} skeleton={railSkeleton}>
        {(items) => <ProductRail label={t('product.recent.label')} products={items} />}
      </QueryBoundary>
    </section>
  );
}
