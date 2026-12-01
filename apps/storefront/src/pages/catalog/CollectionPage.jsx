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

/** A curated collection (/collections/:slug): rule-based, so it always reflects the catalogue. */
export function CollectionPage() {
  const { slug } = useParams();
  const query = useCollection(slug);
  const others = useCollections();

  if (query.isPending) return <HeaderSkeleton />;
  if (query.isError) {
    return query.error?.status === 404
      ? <ResourceNotFound what="collection" backTo="/collections" backLabel="All collections" />
      : <ErrorState title="We could not load this collection" onRetry={() => query.refetch()} />;
  }
  const collection = query.data;
  const chips = (others.data ?? []).map((c) => ({ key: c.slug, label: c.title, to: `/collections/${c.slug}`, count: c.productCount }));

  return (
    <>
      <PageMeta title={collection.title} description={collection.description} />
      <PageHeader
        eyebrow="Collection"
        title={collection.title}
        description={collection.description}
        breadcrumbs={[{ label: 'Home', to: '/' }, { label: 'Collections', to: '/collections' }, { label: collection.title }]}
      >
        <ChipLinks className="mt-6" label="Collections" items={chips} current={slug} />
      </PageHeader>
      <CatalogListing collection={slug} />
    </>
  );
}

/** All collections (/collections). */
export function CollectionsIndexPage() {
  const query = useCollections();
  return (
    <>
      <PageMeta title="Collections" description="Curated collections: best sellers, new arrivals, regional treasures, gifts and more." />
      <PageHeader
        eyebrow="Curated"
        title="Collections"
        description="Edits that bring together the best of the catalogue. They update automatically as products change."
        breadcrumbs={[{ label: 'Home', to: '/' }, { label: 'Collections' }]}
      />
      <div className="container-page py-10">
        <QueryBoundary
          query={query}
          errorTitle="We could not load collections"
          skeleton={<ul className="grid grid-cols-2 gap-3 md:grid-cols-4 md:gap-5">{Array.from({ length: 8 }, (_, i) => <li key={i}><CategoryCardSkeleton /></li>)}</ul>}
          isEmpty={(d) => d.length === 0}
          empty={<EmptyState icon={LayoutGrid} title="No collections yet" action={<Button as={Link} to="/shop">Shop all</Button>} />}
        >
          {(collections) => (
            <ul className="grid grid-cols-2 gap-3 md:grid-cols-4 md:gap-5">
              {collections.map((c) => (
                <li key={c.slug}><CategoryCard category={{ name: c.title, to: `/collections/${c.slug}`, image: c.image, art: c.art, count: c.productCount }} /></li>
              ))}
            </ul>
          )}
        </QueryBoundary>
      </div>
    </>
  );
}
