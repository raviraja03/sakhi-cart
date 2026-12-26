import { Link } from 'react-router-dom';
import { PackageSearch } from 'lucide-react';
import { categories } from '../../constants/navigation.js';
import Button from '../ui/Button.jsx';
import EmptyState from '../ui/EmptyState.jsx';
import { useT } from '../../i18n/useT.js';

/**
 * Useful empty state (PRD §8.2): explains why, offers a spelling suggestion, a way to undo filters,
 * and category links so the visitor is never at a dead end.
 */
export default function NoResults({ query, didYouMean, hasFilters, onClearAll, onSuggestion }) {
  const t = useT();
  return (
    <div>
      <EmptyState
        icon={PackageSearch}
        title={query ? t('catalog.noResults.forQuery', { query }) : t('catalog.noResults.forFilters')}
        description={
          hasFilters
            ? t('catalog.noResults.tryFilters')
            : t('catalog.noResults.trySpelling')
        }
        action={
          <>
            {hasFilters && <Button onClick={onClearAll}>{t('catalog.noResults.clearFilters')}</Button>}
            {didYouMean && (
              <Button variant="secondary" onClick={() => onSuggestion(didYouMean)}>
                {t('catalog.noResults.searchFor', { term: didYouMean })}
              </Button>
            )}
          </>
        }
      />
      <div className="mx-auto max-w-2xl pb-6 text-center">
        <p className="text-small font-medium text-brown">{t('catalog.noResults.browseCategory')}</p>
        <ul className="mt-3 flex flex-wrap justify-center gap-2">
          {categories.map((c) => (
            <li key={c.slug}>
              <Link to={c.to} className="inline-flex min-h-9 coarse:min-h-tap items-center rounded-full border border-brown/25 px-3.5 text-small text-brown hover:border-pink hover:text-pink">
                {t.or(c.labelKey, c.name)}
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
