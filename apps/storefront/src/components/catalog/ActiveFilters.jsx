import { X } from 'lucide-react';
import { buildChips } from '../../features/catalog/chips.js';
import { useT } from '../../i18n/useT.js';

/** Removable chips for every active filter, plus Clear all. */
export default function ActiveFilters({ filters, facets, onToggle, onPrice, onInStock, onClearAll }) {
  const t = useT();
  const chips = buildChips(filters, facets, t);
  if (chips.length === 0) return null;

  function remove(chip) {
    if (chip.remove.type === 'toggle') onToggle(chip.remove.key, chip.remove.value);
    else if (chip.remove.type === 'price') onPrice(undefined, undefined);
    else onInStock(false);
  }

  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t('catalog.active.label')}>
      {chips.map((chip) => (
        <button
          key={chip.id}
          type="button"
          onClick={() => remove(chip)}
          aria-label={t('catalog.active.remove', { group: chip.group, label: chip.label })}
          className="group inline-flex min-h-9 coarse:min-h-tap items-center gap-1.5 rounded-full border border-pink/40 bg-pink-50 pl-3 pr-2 text-small text-pink-600 transition-colors hover:bg-pink hover:text-white"
        >
          <span><span className="text-caption opacity-70">{chip.group}: </span>{chip.label}</span>
          <X className="size-3.5" aria-hidden="true" />
        </button>
      ))}
      <button type="button" onClick={onClearAll} className="min-h-9 coarse:min-h-tap rounded px-2 text-small font-medium text-brown underline underline-offset-4 hover:text-pink">
        {t('common.clearAll')}
      </button>
    </div>
  );
}
