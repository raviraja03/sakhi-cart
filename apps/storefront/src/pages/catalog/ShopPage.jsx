import CatalogListing from '../../components/catalog/CatalogListing.jsx';
import PageHeader from '../../components/layout/PageHeader.jsx';
import PageMeta from '../../components/layout/PageMeta.jsx';
import { useT } from '../../i18n/useT.js';

/** Shop All: the whole catalogue with filters, sorting and pagination. */
export default function ShopPage() {
  const t = useT();
  return (
    <>
      <PageMeta title={t('catalog.shop.metaTitle')} description={t('catalog.shop.metaDescription')} />
      <PageHeader
        eyebrow={t('nav.groups.shop')}
        title={t('catalog.shop.title')}
        description={t('catalog.shop.body')}
        breadcrumbs={[{ label: t('nav.home'), to: '/' }, { label: t('nav.groups.shop') }]}
      />
      <CatalogListing />
    </>
  );
}
