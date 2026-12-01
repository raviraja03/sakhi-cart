import { Link, useSearchParams } from 'react-router-dom';
import { Search } from 'lucide-react';
import CatalogListing from '../../components/catalog/CatalogListing.jsx';
import { categories } from '../../constants/navigation.js';
import PageHeader from '../../components/layout/PageHeader.jsx';
import PageMeta from '../../components/layout/PageMeta.jsx';
import Button from '../../components/ui/Button.jsx';
import EmptyState from '../../components/ui/EmptyState.jsx';

/** Search results (/search?q=...). Typo-tolerant; the no-results state suggests corrections and categories. */
export default function SearchPage() {
  const [searchParams] = useSearchParams();
  const q = (searchParams.get('q') ?? '').trim();

  if (!q) {
    return (
      <>
        <PageMeta title="Search" noindex />
        <PageHeader eyebrow="Search" title="What are you looking for?" breadcrumbs={[{ label: 'Home', to: '/' }, { label: 'Search' }]} />
        <div className="container-page py-8">
          <EmptyState
            icon={Search}
            title="Search the shop"
            description="Use the search box above to find products, crafts, regions or sellers."
            action={<Button as={Link} to="/shop">Browse all products</Button>}
          />
          <ul className="mx-auto flex max-w-2xl flex-wrap justify-center gap-2">
            {categories.map((c) => (
              <li key={c.slug}><Link to={c.to} className="inline-flex min-h-9 items-center rounded-full border border-brown/25 px-3.5 text-small text-brown hover:border-pink hover:text-pink">{c.name}</Link></li>
            ))}
          </ul>
        </div>
      </>
    );
  }

  return (
    <>
      <PageMeta title={`Search: ${q}`} noindex />
      <PageHeader eyebrow="Search results" title={`Results for “${q}”`} breadcrumbs={[{ label: 'Home', to: '/' }, { label: 'Search' }]} />
      <CatalogListing />
    </>
  );
}
