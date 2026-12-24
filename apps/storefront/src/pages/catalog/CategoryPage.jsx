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
import { useT } from '../../i18n/useT.js';

/** Category listing (/category/:slug) and subcategory listing (/category/:slug/:sub). */
export default function CategoryPage() {
  const t = useT();
  const { slug, sub } = useParams();
  const query = useCategory(slug);
  const scope = useMemo(() => (sub ? { category: slug, subcategory: sub } : { category: slug }), [slug, sub]);

  if (query.isPending) return <HeaderSkeleton />;
  if (query.isError) {
    return query.error?.status === 404
      ? <ResourceNotFound what="category" />
      : <ErrorState title={t('catalog.category.loadError')} onRetry={() => query.refetch()} />;
  }
  const category = query.data;
  const categoryName = t.taxonomy('category', category.slug ?? slug, category.name);
  const subcategory = sub ? category.subcategories.find((s) => s.slug === sub) : null;
  if (sub && !subcategory) return <ResourceNotFound what="subcategory" backTo={`/category/${slug}`} backLabel={t('catalog.category.backTo', { name: categoryName })} />;

  const subName = subcategory ? t.taxonomy('subcategory', subcategory.slug, subcategory.name) : null;
  const title = subcategory ? subName : categoryName;
  const chips = [
    { key: 'all', label: t('catalog.category.all', { name: categoryName }), to: `/category/${slug}`, count: category.productCount },
    ...category.subcategories.map((s) => ({ key: s.slug, label: t.taxonomy('subcategory', s.slug, s.name), to: `/category/${slug}/${s.slug}`, count: s.productCount })),
  ];

  return (
    <>
      <PageMeta title={subcategory ? `${subName} · ${categoryName}` : categoryName} description={category.description} />
      <PageHeader
        eyebrow={subcategory ? categoryName : t('catalog.category.eyebrow')}
        title={title}
        description={subcategory ? t('catalog.category.subFrom', { sub: subName, category: t.lang === 'en' ? categoryName.toLowerCase() : categoryName }) : category.description}
        breadcrumbs={[
          { label: t('nav.home'), to: '/' },
          { label: t('nav.groups.shop'), to: '/shop' },
          subcategory ? { label: categoryName, to: `/category/${slug}` } : { label: categoryName },
          ...(subcategory ? [{ label: subName }] : []),
        ]}
      >
        <ChipLinks className="mt-6" label={t('catalog.category.subcategories', { name: categoryName })} items={chips} current={sub ?? 'all'} />
      </PageHeader>
      <CatalogListing scope={scope} hide={['category']} />
    </>
  );
}
