import { useRecentStore } from '../../../features/recent/recentStore.js';
import { useProductsByIds, useRelatedProducts } from '../../../hooks/queries.js';
import SectionHeading from '../../layout/SectionHeading.jsx';
import ProductRail from '../ProductRail.jsx';
import QueryBoundary from '../../ui/QueryBoundary.jsx';
import { Skeleton } from '../../ui/Skeleton.jsx';

const railSkeleton = (
  <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
    {Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="aspect-[4/5] rounded-lg" />)}
  </div>
);

/** Related products: same category, craft or seller. Hidden entirely when there are none. */
export function RelatedProducts({ slug }) {
  const query = useRelatedProducts(slug);
  if (query.isSuccess && query.data.length === 0) return null;
  return (
    <section aria-labelledby="related-title" className="container-page pt-section-sm">
      <SectionHeading id="related-title" title="You may also like" description="More from the same craft, category or maker." />
      <QueryBoundary query={query} errorTitle="We could not load related products" skeleton={railSkeleton}>
        {(items) => <ProductRail label="Related products" products={items} />}
      </QueryBoundary>
    </section>
  );
}

/** Products this visitor opened recently (stored only in this browser). Excludes the current product. */
export function RecentlyViewed({ currentId }) {
  const ids = useRecentStore((s) => s.ids);
  const others = ids.filter((id) => id !== currentId).slice(0, 8);
  const query = useProductsByIds(others);
  if (others.length === 0 || (query.isSuccess && query.data.length === 0)) return null;
  return (
    <section aria-labelledby="recent-title" className="container-page pt-section-sm">
      <SectionHeading id="recent-title" title="Recently viewed" description="Pieces you looked at earlier. Stored only in this browser." />
      <QueryBoundary query={query} errorTitle="We could not load recently viewed products" skeleton={railSkeleton}>
        {(items) => <ProductRail label="Recently viewed products" products={items} />}
      </QueryBoundary>
    </section>
  );
}
