import CatalogListing from '../../components/catalog/CatalogListing.jsx';
import PageHeader from '../../components/layout/PageHeader.jsx';
import PageMeta from '../../components/layout/PageMeta.jsx';

/** Shop All: the whole catalogue with filters, sorting and pagination. */
export default function ShopPage() {
  return (
    <>
      <PageMeta title="Shop all products" description="Browse handmade, ODOP, GI-tagged and SHG products from women entrepreneurs and artisans across India." />
      <PageHeader
        eyebrow="Shop"
        title="All products"
        description="Handmade pieces from women-led groups and artisans across India. Filter by craft, region, material or seller."
        breadcrumbs={[{ label: 'Home', to: '/' }, { label: 'Shop' }]}
      />
      <CatalogListing />
    </>
  );
}
