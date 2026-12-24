import { Link, useSearchParams } from 'react-router-dom';
import { Search } from 'lucide-react';
import CatalogListing from '../../components/catalog/CatalogListing.jsx';
import { categories } from '../../constants/navigation.js';
import PageHeader from '../../components/layout/PageHeader.jsx';
import PageMeta from '../../components/layout/PageMeta.jsx';
import Button from '../../components/ui/Button.jsx';
import EmptyState from '../../components/ui/EmptyState.jsx';
import { useT } from '../../i18n/useT.js';

/** Search results (/search?q=...). Typo-tolerant; the no-results state suggests corrections and categories. */
export default function SearchPage() {
  const t = useT();
  const [searchParams] = useSearchParams();
  const q = (searchParams.get('q') ?? '').trim();

  if (!q) {
    return (
      <>
        <PageMeta title={t('catalog.search.metaTitle')} noindex />
        <PageHeader eyebrow={t('catalog.search.eyebrow')} title={t('catalog.search.prompt')} breadcrumbs={[{ label: t('nav.home'), to: '/' }, { label: t('catalog.search.eyebrow') }]} />
        <div className="container-page py-8">
          <EmptyState
            icon={Search}
            title={t('catalog.search.emptyTitle')}
            description={t('catalog.search.emptyBody')}
            action={<Button as={Link} to="/shop">{t('catalog.search.browseAll')}</Button>}
          />
          <ul className="mx-auto flex max-w-2xl flex-wrap justify-center gap-2">
            {categories.map((c) => (
              <li key={c.slug}><Link to={c.to} className="inline-flex min-h-9 items-center rounded-full border border-brown/25 px-3.5 text-small text-brown hover:border-pink hover:text-pink">{t.or(c.labelKey, c.name)}</Link></li>
            ))}
          </ul>
        </div>
      </>
    );
  }

  return (
    <>
      <PageMeta title={t('catalog.search.resultsMeta', { q })} noindex />
      <PageHeader eyebrow={t('catalog.search.resultsEyebrow')} title={t('catalog.search.resultsTitle', { q })} breadcrumbs={[{ label: t('nav.home'), to: '/' }, { label: t('catalog.search.eyebrow') }]} />
      <CatalogListing />
    </>
  );
}
