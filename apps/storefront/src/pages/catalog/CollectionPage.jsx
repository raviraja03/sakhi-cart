import { Link, useParams } from 'react-router-dom';
import CatalogListing from '../../components/catalog/CatalogListing.jsx';
import ChipLinks from '../../components/catalog/ChipLinks.jsx';
import HeaderSkeleton from '../../components/catalog/HeaderSkeleton.jsx';
import CategoryCard from '../../components/content/CategoryCard.jsx';
import PageHeader from '../../components/layout/PageHeader.jsx';
import PageMeta from '../../components/layout/PageMeta.jsx';
import EmptyState from '../../components/ui/EmptyState.jsx';
import ErrorState from '../../components/ui/ErrorState.jsx';
import QueryBoundary from '../../components/ui/QueryBoundary.jsx';
import ResourceNotFound from '../../components/ui/ResourceNotFound.jsx';
import { CategoryCardSkeleton } from '../../components/ui/Skeleton.jsx';
import { LayoutGrid } from 'lucide-react';
import Button from '../../components/ui/Button.jsx';
import { useCollection, useCollections } from '../../hooks/queries.js';
import { useT } from '../../i18n/useT.js';

/** A curated collection (/collections/:slug): rule-based, so it always reflects the catalogue. */
export function CollectionPage() {
  const t = useT();
  const { slug } = useParams();
  const query = useCollection(slug);
  const others = useCollections();

  // Wait for the chip row too, so it does not push the listing down when it arrives.
  if (query.isPending || others.isPending) return <HeaderSkeleton />;
  if (query.isError) {
    return query.error?.status === 404
      ? <ResourceNotFound what="collection" backTo="/collections" backLabel={t('catalog.collection.all')} />
      : <ErrorState title={t('catalog.collection.loadError')} onRetry={() => query.refetch()} />;
  }
  const collection = query.data;
  const title = t.taxonomy('collection', collection.slug ?? slug, collection.title);
  const chips = (others.data ?? []).map((c) => ({ key: c.slug, label: t.taxonomy('collection', c.slug, c.title), to: `/collections/${c.slug}`, count: c.productCount }));

  return (
    <>
      <PageMeta title={title} description={collection.description} />
      <PageHeader
        eyebrow={t('catalog.collection.eyebrow')}
        title={title}
        description={collection.description}
        breadcrumbs={[{ label: t('nav.home'), to: '/' }, { label: t('catalog.collection.indexTitle'), to: '/collections' }, { label: title }]}
      >
        <ChipLinks className="mt-6" label={t('catalog.collection.indexTitle')} items={chips} current={slug} />
      </PageHeader>
      <CatalogListing collection={slug} />
    </>
  );
}

/** All collections (/collections). */
export function CollectionsIndexPage() {
  const t = useT();
  const query = useCollections();
  return (
    <>
      <PageMeta title={t('catalog.collection.indexTitle')} description={t('catalog.collection.indexDescription')} />
      <PageHeader
        eyebrow={t('catalog.collection.indexEyebrow')}
        title={t('catalog.collection.indexTitle')}
        description={t('catalog.collection.indexBody')}
        breadcrumbs={[{ label: t('nav.home'), to: '/' }, { label: t('catalog.collection.indexTitle') }]}
      />
      <div className="container-page py-10">
        <QueryBoundary
          query={query}
          errorTitle={t('common.loadError.collections')}
          skeleton={<ul className="grid grid-cols-2 gap-3 md:grid-cols-4 md:gap-5">{Array.from({ length: 8 }, (_, i) => <li key={i}><CategoryCardSkeleton /></li>)}</ul>}
          isEmpty={(d) => d.length === 0}
          empty={<EmptyState icon={LayoutGrid} title={t('catalog.collection.empty')} action={<Button as={Link} to="/shop">{t('home.categories.shopAll')}</Button>} />}
        >
          {(collections) => (
            <ul className="grid grid-cols-2 gap-3 md:grid-cols-4 md:gap-5">
              {collections.map((c) => (
                <li key={c.slug}><CategoryCard category={{ name: t.taxonomy('collection', c.slug, c.title), to: `/collections/${c.slug}`, image: c.image, art: c.art, count: c.productCount }} /></li>
              ))}
            </ul>
          )}
        </QueryBoundary>
      </div>
    </>
  );
}
