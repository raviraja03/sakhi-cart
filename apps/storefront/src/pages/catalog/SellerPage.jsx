import { useMemo } from 'react';
import { Link, useParams } from 'react-router-dom';
import { MapPin, Package, Users } from 'lucide-react';
import CatalogListing from '../../components/catalog/CatalogListing.jsx';
import HeaderSkeleton from '../../components/catalog/HeaderSkeleton.jsx';
import PageMeta from '../../components/layout/PageMeta.jsx';
import { SellerAvatar, SellerCover } from '../../components/sellers/SakhiCard.jsx';
import Badge from '../../components/ui/Badge.jsx';
import StructuredData from '../../components/layout/StructuredData.jsx';
import { sellerStructuredData } from '../../lib/structuredData.js';
import Breadcrumbs from '../../components/ui/Breadcrumbs.jsx';
import ErrorState from '../../components/ui/ErrorState.jsx';
import ResourceNotFound from '../../components/ui/ResourceNotFound.jsx';
import { useSeller } from '../../hooks/queries.js';
import { useT } from '../../i18n/useT.js';

const chip = 'inline-flex min-h-9 items-center rounded-full border border-brown/25 px-3.5 text-small text-brown hover:border-pink hover:text-pink';

/** Seller / SHG / artisan profile (/sellers/:slug): cover, profile details, story, product collection and their products. */
export default function SellerPage() {
  const t = useT();
  const { slug } = useParams();
  const query = useSeller(slug);
  const scope = useMemo(() => ({ seller: slug }), [slug]);

  if (query.isPending) return <HeaderSkeleton />;
  if (query.isError) {
    return query.error?.status === 404
      ? <ResourceNotFound what="seller" backTo="/meet-our-sakhis" backLabel={t('nav.links.meetOurSakhis')} />
      : <ErrorState title={t('catalog.seller.loadError')} onRetry={() => query.refetch()} />;
  }
  const seller = query.data;
  const regionName = t.taxonomy('region', seller.regionSlug, seller.regionName);

  return (
    <>
      <PageMeta title={seller.displayName} description={`${seller.tagline}. ${seller.district}, ${regionName}.`} />
      <StructuredData data={sellerStructuredData(seller)} />
      <section className="border-b border-line bg-white" aria-labelledby="seller-name">
        <div className="container-page py-4">
          <Breadcrumbs items={[{ label: t('nav.home'), to: '/' }, { label: t('nav.links.meetOurSakhis'), to: '/meet-our-sakhis' }, { label: seller.displayName }]} />
        </div>
        <div className="relative h-40 overflow-hidden bg-brown-50 md:h-56">
          <SellerCover seller={seller} sizes="100vw" />
        </div>
        {seller.coverImage && !seller.coverIsOwn && (
          <p className="container-page pt-1.5 text-right text-caption text-brown-muted">
            {t('catalog.seller.illustrative')} <Link to="/image-credits" className="underline underline-offset-4 hover:text-pink">{t('catalog.seller.photoCredits')}</Link>
          </p>
        )}
        <div className="container-page pb-8">
          <div className="flex flex-col gap-5 md:flex-row md:items-end">
            <SellerAvatar seller={seller} className="relative -mt-12 grid size-24 shrink-0 place-items-center rounded-full bg-ivory text-h2 font-semibold text-pink ring-4 ring-white md:-mt-14 md:size-28" />
            <div className="min-w-0 flex-1 md:pb-1">
              <h1 id="seller-name" className="text-h1">{seller.displayName}</h1>
              <p className="mt-1 text-body-lg text-brown-muted">{seller.tagline}</p>
            </div>
          </div>

          <ul className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2 text-small text-brown-muted">
            <li className="inline-flex items-center gap-1.5">
              <MapPin className="size-4" aria-hidden="true" /> {seller.district}, <Link to={`/regions/${seller.regionSlug}`} className="underline underline-offset-4 hover:text-pink">{regionName}</Link>
            </li>
            <li className="inline-flex items-center gap-1.5"><Users className="size-4" aria-hidden="true" /> {t.taxonomy('groupType', seller.groupType, seller.groupTypeLabel)}</li>
            <li className="inline-flex items-center gap-1.5"><Package className="size-4" aria-hidden="true" /> {t('catalog.seller.products', { count: seller.productCount })}</li>
            <li><Badge tone="solid-brown" size="sm">{t('catalog.seller.sample')}</Badge></li>
          </ul>

          <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
            <div>
              <h2 className="text-h4">{t('catalog.seller.story')}</h2>
              <p className="mt-2 max-w-prose text-brown-muted">{seller.story}</p>
            </div>
            <div className="space-y-5">
              <div>
                <h2 className="text-h4">{t('catalog.seller.crafts')}</h2>
                <ul className="mt-2 flex flex-wrap gap-2">
                  {seller.crafts.map((c) => <li key={c.slug}><Link to={`/crafts/${c.slug}`} className={chip}>{t.taxonomy('craft', c.slug, c.name)}</Link></li>)}
                </ul>
              </div>
              <div>
                <h2 className="text-h4">{t('catalog.seller.collection')}</h2>
                <ul className="mt-2 flex flex-wrap gap-2">
                  {seller.categories.map((c) => <li key={c.slug}><Link to={`?category=${c.slug}#seller-products`} className={chip}>{t.taxonomy('category', c.slug, c.name)}</Link></li>)}
                </ul>
              </div>
            </div>
          </div>
        </div>
      </section>
      <div id="seller-products" className="scroll-mt-28" />
      <CatalogListing scope={scope} hide={['seller']} />
    </>
  );
}
