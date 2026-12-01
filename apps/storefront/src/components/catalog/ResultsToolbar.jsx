import { SlidersHorizontal } from 'lucide-react';
import { SORT_LABELS } from '../../features/catalog/params.js';
import Button from '../ui/Button.jsx';
import Select from '../ui/Select.jsx';

/** Result count, sort select and (below lg) the Filters button. The count is a polite live region. */
export default function ResultsToolbar({ page, pageSize, total, sort, hasQuery, activeCount, onSort, onOpenFilters, busy }) {
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(page * pageSize, total);
  const options = hasQuery ? ['relevance', 'popularity', 'newest', 'price-asc', 'price-desc'] : ['popularity', 'newest', 'price-asc', 'price-desc'];

  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p aria-live="polite" aria-busy={busy || undefined} className="text-small text-brown-muted">
        {total === 0 ? 'No products' : <>Showing <strong className="font-semibold text-brown">{from}–{to}</strong> of <strong className="font-semibold text-brown">{total}</strong> {total === 1 ? 'product' : 'products'}</>}
      </p>
      <div className="flex items-center gap-2">
        <Button variant="neutral" size="sm" leftIcon={SlidersHorizontal} onClick={onOpenFilters} className="lg:hidden">
          Filters{activeCount > 0 ? ` (${activeCount})` : ''}
        </Button>
        <label htmlFor="sort-select" className="sr-only">Sort products</label>
        <div className="w-48">
          <Select id="sort-select" value={sort} onChange={(e) => onSort(e.target.value)} className="min-h-10 text-small">
            {options.map((s) => <option key={s} value={s}>{SORT_LABELS[s]}</option>)}
          </Select>
        </div>
      </div>
    </div>
  );
}
