import { SlidersHorizontal } from 'lucide-react';
import Button from '../ui/Button.jsx';
import Select from '../ui/Select.jsx';
import { useT } from '../../i18n/useT.js';

/** Result count, sort select and (below lg) the Filters button. The count is a polite live region. */
export default function ResultsToolbar({ page, pageSize, total, sort, hasQuery, activeCount, onSort, onOpenFilters, busy }) {
  const t = useT();
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(page * pageSize, total);
  const options = hasQuery ? ['relevance', 'popularity', 'newest', 'price-asc', 'price-desc'] : ['popularity', 'newest', 'price-asc', 'price-desc'];

  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p aria-live="polite" aria-busy={busy || undefined} className="text-small text-brown-muted">
        {total === 0 ? t('catalog.results.none') : t.rich('catalog.results.showing', { b: (s) => <strong className="font-semibold text-brown">{s}</strong> }, { from, to, total, count: total })}
      </p>
      <div className="flex items-center gap-2">
        <Button variant="neutral" size="sm" leftIcon={SlidersHorizontal} onClick={onOpenFilters} className="lg:hidden">
          {activeCount > 0 ? t('catalog.filtersCount', { count: activeCount }) : t('catalog.filters')}
        </Button>
        <label htmlFor="sort-select" className="sr-only">{t('catalog.results.sortLabel')}</label>
        <div className="w-48">
          <Select id="sort-select" value={sort} onChange={(e) => onSort(e.target.value)} className="min-h-10 text-small">
            {options.map((s) => <option key={s} value={s}>{t(`catalog.sort.${s}`)}</option>)}
          </Select>
        </div>
      </div>
    </div>
  );
}
