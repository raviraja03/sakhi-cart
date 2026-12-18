import { Link } from 'react-router-dom';
import { ArrowRight, Gift, PackageSearch } from 'lucide-react';
import { useProducts } from '../../hooks/queries.js';
import CraftArt from '../art/CraftArt.jsx';
import SectionHeading from '../layout/SectionHeading.jsx';
import ProductRail, { ProductGrid } from '../product/ProductRail.jsx';
import Button from '../ui/Button.jsx';
import EmptyState from '../ui/EmptyState.jsx';
import QueryBoundary from '../ui/QueryBoundary.jsx';
import Reveal from '../ui/Reveal.jsx';
import { ProductCardSkeleton } from '../ui/Skeleton.jsx';

const skeletonGrid = (n, cols) => (
  <ul className={`grid gap-x-3 gap-y-8 md:gap-x-5 ${cols}`}>
    {Array.from({ length: n }, (_, i) => <li key={i}><ProductCardSkeleton /></li>)}
  </ul>
);

const emptyProducts = (
  <EmptyState icon={PackageSearch} title="Nothing to show yet" description="New pieces are added all the time." action={<Button as={Link} to="/shop">Browse the shop</Button>} />
);

/** `config` comes from the admin panel (Content > Homepage sections): which collection the section shows, and how many. */
const pick = (config, collection, limit) => ({ collection: config?.collection ?? collection, pageSize: config?.limit ?? limit });

export function BestSellersSection({ config }) {
  const { collection, pageSize } = pick(config, 'best-sellers', 12);
  const query = useProducts({ collection, pageSize });
  return (
    <section aria-labelledby="best-title" className="container-page pt-section">
      <SectionHeading
        id="best-title"
        eyebrow="Most loved"
        title="Best sellers"
        description="The pieces our sample customers keep coming back to."
        action={{ to: `/collections/${collection}`, label: 'View all best sellers' }}
      />
      <QueryBoundary
        query={query}
        errorTitle="We could not load best sellers"
        skeleton={skeletonGrid(4, 'grid-cols-2 lg:grid-cols-4')}
        isEmpty={(d) => d.items.length === 0}
        empty={emptyProducts}
      >
        {(data) => <ProductRail label="Best sellers" products={data.items} />}
      </QueryBoundary>
    </section>
  );
}

export function NewArrivalsSection({ config }) {
  const { collection, pageSize } = pick(config, 'new-arrivals', 8);
  const query = useProducts({ collection, pageSize });
  return (
    <section aria-labelledby="new-title" className="container-page pt-section">
      <SectionHeading
        id="new-title"
        eyebrow="Just in"
        title="New arrivals"
        description="Fresh from the makers this season."
        action={{ to: `/collections/${collection}`, label: 'View all new arrivals' }}
      />
      <QueryBoundary
        query={query}
        errorTitle="We could not load new arrivals"
        skeleton={skeletonGrid(8, 'grid-cols-2 md:grid-cols-3 lg:grid-cols-4')}
        isEmpty={(d) => d.items.length === 0}
        empty={emptyProducts}
      >
        {(data) => <Reveal><ProductGrid products={data.items} /></Reveal>}
      </QueryBoundary>
    </section>
  );
}

const giftingLinks = [
  { to: '/collections/gifts', label: 'Gifts' },
  { to: '/collections/wedding-favours', label: 'Wedding favours' },
  { to: '/collections/under-999', label: 'Under ₹999' },
  { to: '/corporate-enquiry', label: 'Corporate gifting' },
];

export function FestiveSection({ config }) {
  const { collection, pageSize } = pick(config, 'festive-gifting', 4);
  const query = useProducts({ collection, pageSize });
  return (
    <section aria-labelledby="festive-title" className="pt-section">
      <div className="container-page">
        <Reveal className="relative overflow-hidden rounded-lg bg-pink text-white">
          <div className="motif-jaali absolute inset-0 opacity-70" aria-hidden="true" />
          <div className="relative grid items-center gap-6 p-6 md:p-10 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
            <div>
              <p className="flex items-center gap-2 text-eyebrow uppercase text-gold"><Gift className="size-4" aria-hidden="true" /> Festive & gifting</p>
              <h2 id="festive-title" className="mt-3 text-h1 !text-white">Gifts that carry a story</h2>
              <p className="mt-3 max-w-prose text-body-lg text-white/90">
                For festivals, weddings and thank-yous: handmade pieces, wrapped with the story of the women who made them.
              </p>
              <ul className="mt-6 flex flex-wrap gap-2">
                {giftingLinks.map((l) => (
                  <li key={l.to}>
                    <Link to={l.to} className="inline-flex min-h-10 items-center rounded-full border border-white/50 px-4 text-small font-medium text-white transition-colors hover:bg-white hover:text-pink">
                      {l.label}
                    </Link>
                  </li>
                ))}
              </ul>
              <Link to={`/collections/${collection}`} className="group mt-6 inline-flex items-center gap-1.5 text-small font-semibold text-gold underline-offset-4 hover:underline">
                Explore the festive edit <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
              </Link>
            </div>
            <div className="hidden h-52 overflow-hidden rounded-lg ring-2 ring-white/30 lg:block" aria-hidden="true">
              <CraftArt pattern="bandhani" palette="gold" scale={1.3} decorative />
            </div>
          </div>
        </Reveal>

        <div className="mt-8">
          <QueryBoundary
            query={query}
            errorTitle="We could not load the festive edit"
            skeleton={skeletonGrid(4, 'grid-cols-2 lg:grid-cols-4')}
            isEmpty={(d) => d.items.length === 0}
            empty={emptyProducts}
          >
            {(data) => <ProductGrid products={data.items} className="md:grid-cols-4" />}
          </QueryBoundary>
        </div>
      </div>
    </section>
  );
}
