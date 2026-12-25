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
import { useT } from '../../i18n/useT.js';

const skeletonGrid = (n, cols) => (
  <ul className={`grid gap-x-3 gap-y-8 md:gap-x-5 ${cols}`}>
    {Array.from({ length: n }, (_, i) => <li key={i}><ProductCardSkeleton /></li>)}
  </ul>
);

function EmptyProducts() {
  const t = useT();
  return <EmptyState icon={PackageSearch} title={t('home.emptyProducts.title')} description={t('home.emptyProducts.body')} action={<Button as={Link} to="/shop">{t('common.browseShop')}</Button>} />;
}
const emptyProducts = <EmptyProducts />;

/** `config` comes from the admin panel (Content > Homepage sections): which collection the section shows, and how many. */
const pick = (config, collection, limit) => ({ collection: config?.collection ?? collection, pageSize: config?.limit ?? limit });

export function BestSellersSection({ config }) {
  const t = useT();
  const { collection, pageSize } = pick(config, 'best-sellers', 12);
  const query = useProducts({ collection, pageSize });
  return (
    <section aria-labelledby="best-title" className="container-page pt-section">
      <SectionHeading
        id="best-title"
        eyebrow={t('home.bestSellers.eyebrow')}
        title={t('home.bestSellers.title')}
        description={t('home.bestSellers.body')}
        action={{ to: `/collections/${collection}`, label: t('home.bestSellers.viewAll') }}
      />
      <QueryBoundary
        query={query}
        errorTitle={t('common.loadError.bestSellers')}
        skeleton={skeletonGrid(4, 'grid-cols-2 lg:grid-cols-4')}
        isEmpty={(d) => d.items.length === 0}
        empty={emptyProducts}
      >
        {(data) => <ProductRail label={t('home.bestSellers.title')} products={data.items} />}
      </QueryBoundary>
    </section>
  );
}

export function NewArrivalsSection({ config }) {
  const t = useT();
  const { collection, pageSize } = pick(config, 'new-arrivals', 8);
  const query = useProducts({ collection, pageSize });
  return (
    <section aria-labelledby="new-title" className="container-page pt-section">
      <SectionHeading
        id="new-title"
        eyebrow={t('home.newArrivals.eyebrow')}
        title={t('home.newArrivals.title')}
        description={t('home.newArrivals.body')}
        action={{ to: `/collections/${collection}`, label: t('home.newArrivals.viewAll') }}
      />
      <QueryBoundary
        query={query}
        errorTitle={t('common.loadError.newArrivals')}
        skeleton={skeletonGrid(8, 'grid-cols-2 md:grid-cols-3 lg:grid-cols-4')}
        isEmpty={(d) => d.items.length === 0}
        empty={emptyProducts}
      >
        {(data) => <Reveal><ProductGrid products={data.items} className="max-md:[&>li:nth-child(n+5)]:hidden" /></Reveal>}
      </QueryBoundary>
    </section>
  );
}

const giftingLinks = [
  { to: '/collections/gifts', labelKey: 'home.festive.links.gifts' },
  { to: '/collections/wedding-favours', labelKey: 'home.festive.links.wedding' },
  { to: '/collections/under-999', labelKey: 'home.festive.links.under999' },
  { to: '/corporate-enquiry', labelKey: 'home.festive.links.corporate' },
];

export function FestiveSection({ config }) {
  const t = useT();
  const { collection, pageSize } = pick(config, 'festive-gifting', 4);
  const query = useProducts({ collection, pageSize });
  return (
    <section aria-labelledby="festive-title" className="pt-section">
      <div className="container-page">
        <Reveal className="relative overflow-hidden rounded-lg bg-pink text-white">
          <div className="motif-jaali absolute inset-0 opacity-70" aria-hidden="true" />
          <div className="relative grid items-center gap-6 p-6 md:p-10 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
            <div>
              <p className="flex items-center gap-2 text-eyebrow uppercase text-gold"><Gift className="size-4" aria-hidden="true" /> {t('home.festive.eyebrow')}</p>
              <h2 id="festive-title" className="mt-3 text-h1 !text-white">{t('home.festive.title')}</h2>
              <p className="mt-3 max-w-prose text-body-lg text-white/90">
                {t('home.festive.body')}
              </p>
              <ul className="mt-6 flex flex-wrap gap-2">
                {giftingLinks.map((l) => (
                  <li key={l.to}>
                    <Link to={l.to} className="inline-flex min-h-10 items-center rounded-full border border-white/50 px-4 coarse:min-h-tap text-small font-medium text-white transition-colors hover:bg-white hover:text-pink">
                      {t(l.labelKey)}
                    </Link>
                  </li>
                ))}
              </ul>
              <Link to={`/collections/${collection}`} className="group mt-6 inline-flex items-center gap-1.5 text-small font-semibold text-gold coarse:min-h-tap underline-offset-4 hover:underline">
                {t('home.festive.explore')} <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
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
            errorTitle={t('common.loadError.festive')}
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
