import { useMemo } from 'react';
import { Link, useParams } from 'react-router-dom';
import CatalogListing from '../../components/catalog/CatalogListing.jsx';
import ChipLinks from '../../components/catalog/ChipLinks.jsx';
import HeaderSkeleton from '../../components/catalog/HeaderSkeleton.jsx';
import PageHeader from '../../components/layout/PageHeader.jsx';
import PageMeta from '../../components/layout/PageMeta.jsx';
import ErrorState from '../../components/ui/ErrorState.jsx';
import ResourceNotFound from '../../components/ui/ResourceNotFound.jsx';
import { useCraft, useRegion } from '../../hooks/queries.js';
import { useT } from '../../i18n/useT.js';

function SellerLinks({ sellers }) {
  const t = useT();
  if (!sellers?.length) return null;
  return (
    <p className="mt-4 text-small text-brown-muted">
      {t('catalog.place.madeBy')}{' '}
      {sellers.map((s, i) => (
        <span key={s.id}>
          {i > 0 && ', '}
          <Link to={`/sellers/${s.slug}`} className="font-medium text-pink underline underline-offset-4 hover:text-pink-600">{s.displayName}</Link>
        </span>
      ))}
      .
    </p>
  );
}

/** Region / state page (/regions/:slug): the crafts and sellers of one state. */
export function RegionPage() {
  const t = useT();
  const { slug } = useParams();
  const query = useRegion(slug);
  const scope = useMemo(() => ({ region: slug }), [slug]);

  if (query.isPending) return <HeaderSkeleton />;
  if (query.isError) {
    return query.error?.status === 404
      ? <ResourceNotFound what="region" />
      : <ErrorState title={t('catalog.place.regionLoadError')} onRetry={() => query.refetch()} />;
  }
  const region = query.data;
  const name = t.taxonomy('region', region.slug ?? slug, region.name);
  const crafts = region.crafts.map((c) => ({ key: c.slug, label: t.taxonomy('craft', c.slug, c.name), to: `/crafts/${c.slug}` }));
  return (
    <>
      <PageMeta title={t('catalog.place.regionMeta', { name })} description={t('catalog.place.regionMetaDescription', { name })} />
      <PageHeader
        eyebrow={t('catalog.place.regionEyebrow')}
        title={name}
        description={crafts.length ? t('catalog.place.regionCrafts', { name, crafts: crafts.map((c) => c.label).join(', ') }) : t('catalog.place.regionProducts', { name })}
        breadcrumbs={[{ label: t('nav.home'), to: '/' }, { label: t('catalog.place.regionEyebrow'), to: '/collections/regional-treasures' }, { label: name }]}
      >
        <ChipLinks className="mt-6" label={t('catalog.place.craftsOf', { name })} items={crafts} />
        <SellerLinks sellers={region.sellers} />
      </PageHeader>
      <CatalogListing scope={scope} hide={['region']} />
    </>
  );
}

/** Craft page (/crafts/:slug): what the craft is, who makes it, and its products. */
export function CraftPage() {
  const t = useT();
  const { slug } = useParams();
  const query = useCraft(slug);
  const scope = useMemo(() => ({ craft: slug }), [slug]);

  if (query.isPending) return <HeaderSkeleton />;
  if (query.isError) {
    return query.error?.status === 404
      ? <ResourceNotFound what="craft" />
      : <ErrorState title={t('catalog.place.craftLoadError')} onRetry={() => query.refetch()} />;
  }
  const craft = query.data;
  const name = t.taxonomy('craft', craft.slug ?? slug, craft.name);
  return (
    <>
      <PageMeta title={name} description={craft.description} />
      <PageHeader
        eyebrow={t('catalog.place.craftEyebrow', { region: t.taxonomy('region', craft.regionSlug, craft.regionName) })}
        title={name}
        description={craft.description}
        breadcrumbs={[{ label: t('nav.home'), to: '/' }, { label: t('nav.groups.shop'), to: '/shop' }, { label: name }]}
      >
        <SellerLinks sellers={craft.sellers} />
      </PageHeader>
      <CatalogListing scope={scope} hide={['craft']} />
    </>
  );
}
