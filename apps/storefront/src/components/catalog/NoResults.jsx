import { Link } from 'react-router-dom';
import { PackageSearch } from 'lucide-react';
import { categories } from '../../constants/navigation.js';
import Button from '../ui/Button.jsx';
import EmptyState from '../ui/EmptyState.jsx';

/**
 * Useful empty state (PRD §8.2): explains why, offers a spelling suggestion, a way to undo filters,
 * and category links so the visitor is never at a dead end.
 */
export default function NoResults({ query, didYouMean, hasFilters, onClearAll, onSuggestion }) {
  return (
    <div>
      <EmptyState
        icon={PackageSearch}
        title={query ? `No results for “${query}”` : 'No products match these filters'}
        description={
          hasFilters
            ? 'Try removing a filter or two to see more products.'
            : 'Check the spelling, try a more general word, or browse a category below.'
        }
        action={
          <>
            {hasFilters && <Button onClick={onClearAll}>Clear all filters</Button>}
            {didYouMean && (
              <Button variant="secondary" onClick={() => onSuggestion(didYouMean)}>
                Search for “{didYouMean}”
              </Button>
            )}
          </>
        }
      />
      <div className="mx-auto max-w-2xl pb-6 text-center">
        <p className="text-small font-medium text-brown">Browse by category</p>
        <ul className="mt-3 flex flex-wrap justify-center gap-2">
          {categories.map((c) => (
            <li key={c.slug}>
              <Link to={c.to} className="inline-flex min-h-9 items-center rounded-full border border-brown/25 px-3.5 text-small text-brown hover:border-pink hover:text-pink">
                {c.name}
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
