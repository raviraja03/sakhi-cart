import { useMemo } from 'react';
import { useParams } from 'react-router-dom';
import CatalogListing from '../../components/catalog/CatalogListing.jsx';
import ChipLinks from '../../components/catalog/ChipLinks.jsx';
import HeaderSkeleton from '../../components/catalog/HeaderSkeleton.jsx';
import PageHeader from '../../components/layout/PageHeader.jsx';
import PageMeta from '../../components/layout/PageMeta.jsx';
import ErrorState from '../../components/ui/ErrorState.jsx';
import ResourceNotFound from '../../components/ui/ResourceNotFound.jsx';
import { useCategory } from '../../hooks/queries.js';

/** Category listing (/category/:slug) and subcategory listing (/category/:slug/:sub). */
export default function CategoryPage() {
  const { slug, sub } = useParams();
  const query = useCategory(slug);
  const scope = useMemo(() => (sub ? { category: slug, subcategory: sub } : { category: slug }), [slug, sub]);

  if (query.isPending) return <HeaderSkeleton />;
  if (query.isError) {
    return query.error?.status === 404
      ? <ResourceNotFound what="category" />
      : <ErrorState title="We could not load this category" onRetry={() => query.refetch()} />;
  }
  const category = query.data;
  const subcategory = sub ? category.subcategories.find((s) => s.slug === sub) : null;
  if (sub && !subcategory) return <ResourceNotFound what="subcategory" backTo={`/category/${slug}`} backLabel={`Back to ${category.name}`} />;

  const title = subcategory ? subcategory.name : category.name;
  const chips = [
    { key: 'all', label: `All ${category.name}`, to: `/category/${slug}`, count: category.productCount },
    ...category.subcategories.map((s) => ({ key: s.slug, label: s.name, to: `/category/${slug}/${s.slug}`, count: s.productCount })),
  ];

  return (
    <>
      <PageMeta title={subcategory ? `${subcategory.name} · ${category.name}` : category.name} description={category.description} />
      <PageHeader
        eyebrow={subcategory ? category.name : 'Category'}
        title={title}
        description={subcategory ? `${subcategory.name} from our ${category.name.toLowerCase()} collection.` : category.description}
        breadcrumbs={[
          { label: 'Home', to: '/' },
          { label: 'Shop', to: '/shop' },
          subcategory ? { label: category.name, to: `/category/${slug}` } : { label: category.name },
          ...(subcategory ? [{ label: subcategory.name }] : []),
        ]}
      >
        <ChipLinks className="mt-6" label={`${category.name} subcategories`} items={chips} current={sub ?? 'all'} />
      </PageHeader>
      <CatalogListing scope={scope} hide={['category']} />
    </>
  );
}
