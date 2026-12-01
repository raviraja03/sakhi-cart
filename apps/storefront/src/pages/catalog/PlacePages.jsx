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

function SellerLinks({ sellers }) {
  if (!sellers?.length) return null;
  return (
    <p className="mt-4 text-small text-brown-muted">
      Made by{' '}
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
  const { slug } = useParams();
  const query = useRegion(slug);
  const scope = useMemo(() => ({ region: slug }), [slug]);

  if (query.isPending) return <HeaderSkeleton />;
  if (query.isError) {
    return query.error?.status === 404
      ? <ResourceNotFound what="region" />
      : <ErrorState title="We could not load this region" onRetry={() => query.refetch()} />;
  }
  const region = query.data;
  return (
    <>
      <PageMeta title={`Handmade from ${region.name}`} description={`Crafts and products from ${region.name}.`} />
      <PageHeader
        eyebrow="Regional treasures"
        title={region.name}
        description={region.crafts.length ? `Crafts from ${region.name}: ${region.crafts.map((c) => c.name).join(', ')}.` : `Products from ${region.name}.`}
        breadcrumbs={[{ label: 'Home', to: '/' }, { label: 'Regional treasures', to: '/collections/regional-treasures' }, { label: region.name }]}
      >
        <ChipLinks className="mt-6" label={`Crafts of ${region.name}`} items={region.crafts.map((c) => ({ key: c.slug, label: c.name, to: `/crafts/${c.slug}` }))} />
        <SellerLinks sellers={region.sellers} />
      </PageHeader>
      <CatalogListing scope={scope} hide={['region']} />
    </>
  );
}

/** Craft page (/crafts/:slug): what the craft is, who makes it, and its products. */
export function CraftPage() {
  const { slug } = useParams();
  const query = useCraft(slug);
  const scope = useMemo(() => ({ craft: slug }), [slug]);

  if (query.isPending) return <HeaderSkeleton />;
  if (query.isError) {
    return query.error?.status === 404
      ? <ResourceNotFound what="craft" />
      : <ErrorState title="We could not load this craft" onRetry={() => query.refetch()} />;
  }
  const craft = query.data;
  return (
    <>
      <PageMeta title={craft.name} description={craft.description} />
      <PageHeader
        eyebrow={`Craft · ${craft.regionName}`}
        title={craft.name}
        description={craft.description}
        breadcrumbs={[{ label: 'Home', to: '/' }, { label: 'Shop', to: '/shop' }, { label: craft.name }]}
      >
        <SellerLinks sellers={craft.sellers} />
      </PageHeader>
      <CatalogListing scope={scope} hide={['craft']} />
    </>
  );
}
