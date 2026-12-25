import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '../../lib/cn.js';
import { formatINR } from '../../lib/format.js';
import Button from '../ui/Button.jsx';
import Checkbox from '../ui/Checkbox.jsx';
import Input from '../ui/Input.jsx';
import { facetLabel } from '../../features/catalog/chips.js';
import { useT } from '../../i18n/useT.js';

const SHOW_INITIALLY = 6;

/** Collapsible filter group built on <details>, so it is keyboard and screen-reader accessible by default. */
function FilterGroup({ title, activeCount = 0, defaultOpen = true, children }) {
  return (
    <details open={defaultOpen} className="group border-b border-line py-4 first:pt-0">
      <summary className="flex min-h-9 coarse:min-h-tap cursor-pointer list-none items-center justify-between rounded text-small font-semibold text-brown [&::-webkit-details-marker]:hidden">
        <span>
          {title}
          {activeCount > 0 && <span className="ml-2 rounded-full bg-pink px-1.5 py-0.5 text-[11px] text-white">{activeCount}</span>}
        </span>
        <ChevronDown className="size-4 transition-transform group-open:rotate-180" aria-hidden="true" />
      </summary>
      <div className="mt-3">{children}</div>
    </details>
  );
}

/** A list of checkbox options with counts. Long lists collapse behind "Show more". */
function OptionList({ idPrefix, group, options, selected, onToggle }) {
  const t = useT();
  const [expanded, setExpanded] = useState(false);
  // Selected options always stay visible, even if they would be hidden by "show more".
  const visible = expanded ? options : options.filter((o, i) => i < SHOW_INITIALLY || selected.includes(o.value));
  return (
    <div>
      {/* Touch screens: each option's label (its tap target) is a 44px-tall row. */}
      <ul className="space-y-1.5 coarse:space-y-0">
        {visible.map((o) => {
          const isSelected = selected.includes(o.value);
          const empty = o.count === 0 && !isSelected;
          return (
            <li key={o.value} className={cn(empty && 'opacity-50')}>
              <Checkbox
                className="coarse:[&>span:first-child]:mt-3 coarse:[&_label]:py-3"
                id={`${idPrefix}-${o.value}`}
                checked={isSelected}
                disabled={empty}
                onChange={() => onToggle(o.value)}
                label={
                  <span className="flex w-full items-baseline justify-between gap-2 text-small">
                    <span>{facetLabel(t, group, o.value, o.label)}</span>
                    <span className="text-caption text-brown-muted" aria-label={t('catalog.panel.countProducts', { count: o.count })}>{o.count}</span>
                  </span>
                }
              />
            </li>
          );
        })}
      </ul>
      {options.length > SHOW_INITIALLY && (
        <button type="button" onClick={() => setExpanded((e) => !e)} className="mt-2 rounded text-caption font-medium text-pink underline underline-offset-4 hover:text-pink-600 coarse:min-h-tap">
          {expanded ? t('catalog.panel.showFewer') : t('catalog.panel.showAll', { count: options.length })}
        </button>
      )}
    </div>
  );
}

const PRICE_PRESETS = [
  { id: 'under500', min: undefined, max: 499 },
  { id: '500to1000', min: 500, max: 1000 },
  { id: '1000to2500', min: 1000, max: 2500 },
  { id: 'above2500', min: 2500, max: undefined },
];

/** Price range: validated min/max inputs plus quick presets. Rupees in, rupees out. */
function PriceFilter({ min, max, bounds, onApply, idPrefix }) {
  const t = useT();
  const minId = `${idPrefix}-price-min`;
  const maxId = `${idPrefix}-price-max`;
  const errorId = `${idPrefix}-price-error`;
  const [minText, setMinText] = useState(min === undefined ? '' : String(min));
  const [maxText, setMaxText] = useState(max === undefined ? '' : String(max));
  const [error, setError] = useState('');

  function parse(text) {
    if (text.trim() === '') return { value: undefined };
    if (!/^\d+$/.test(text.trim())) return { error: 'catalog.panel.wholeNumbers' };
    return { value: Number(text.trim()) };
  }

  function submit(e) {
    e.preventDefault();
    const a = parse(minText);
    const b = parse(maxText);
    if (a.error || b.error) return setError(a.error ?? b.error);
    if (a.value !== undefined && b.value !== undefined && a.value > b.value) return setError('catalog.panel.minAboveMax');
    setError('');
    onApply(a.value, b.value);
  }

  return (
    <form onSubmit={submit} noValidate>
      <ul className="mb-3 flex flex-wrap gap-1.5">
        {PRICE_PRESETS.map((p) => {
          const on = p.min === min && p.max === max;
          return (
            <li key={p.id}>
              <button
                type="button"
                aria-pressed={on}
                onClick={() => { setMinText(p.min ?? ''); setMaxText(p.max ?? ''); setError(''); onApply(p.min, p.max); }}
                className={cn('min-h-8 coarse:min-h-tap rounded-full border px-3 text-caption transition-colors', on ? 'border-pink bg-pink-50 font-medium text-pink-600' : 'border-brown/25 text-brown hover:bg-brown-50')}
              >
                {t(`catalog.panel.presets.${p.id}`)}
              </button>
            </li>
          );
        })}
      </ul>
      <div className="flex items-end gap-2">
        <div className="min-w-0 flex-1">
          <label htmlFor={minId} className="mb-1 block text-caption text-brown-muted">{t('catalog.panel.min')}</label>
          <Input id={minId} inputMode="numeric" placeholder={bounds ? String(Math.floor(bounds.min / 100)) : '0'} value={minText} onChange={(e) => setMinText(e.target.value)} aria-invalid={error ? true : undefined} aria-describedby={error ? errorId : undefined} />
        </div>
        <span className="pb-3 text-brown-muted" aria-hidden="true">{t('catalog.panel.to')}</span>
        <div className="min-w-0 flex-1">
          <label htmlFor={maxId} className="mb-1 block text-caption text-brown-muted">{t('catalog.panel.max')}</label>
          <Input id={maxId} inputMode="numeric" placeholder={bounds ? String(Math.ceil(bounds.max / 100)) : ''} value={maxText} onChange={(e) => setMaxText(e.target.value)} aria-invalid={error ? true : undefined} />
        </div>
      </div>
      {error && <p id={errorId} role="alert" className="mt-1.5 text-caption font-medium text-pink-600">{t.maybe(error)}</p>}
      <Button type="submit" size="sm" variant="neutral" className="mt-3">{t('catalog.panel.applyPrice')}</Button>
      {bounds && bounds.max > 0 && <p className="mt-2 text-caption text-brown-muted">{t('catalog.panel.range', { min: formatINR(bounds.min), max: formatINR(bounds.max) })}</p>}
    </form>
  );
}

/**
 * The full filter UI, used in the desktop sidebar and inside the mobile drawer.
 * `hide` lists group ids that make no sense on the current page (e.g. "category" on a category page).
 */
export default function FilterPanel({ facets, filters, hide = [], onToggle, onPrice, onInStock, idPrefix = 'f' }) {
  const t = useT();
  if (!facets) return null;
  const sel = (key) => filters[key] ?? [];
  const show = (id) => !hide.includes(id);
  const priceActive = filters.min !== undefined || filters.max !== undefined;
  // Remount the price form when the URL's range changes (e.g. chips, Clear all) so inputs stay in sync.
  const priceKey = `${filters.min ?? ''}-${filters.max ?? ''}`;

  return (
    <div>
      <FilterGroup title={t('catalog.panel.availability')} activeCount={filters.inStock ? 1 : 0}>
        <Checkbox
          id={`${idPrefix}-stock`}
          checked={!!filters.inStock}
          onChange={(e) => onInStock(e.target.checked)}
          label={
            <span className="flex w-full items-baseline justify-between gap-2 text-small">
              <span>{t('catalog.panel.inStockOnly')}</span>
              <span className="text-caption text-brown-muted">{facets.availability.inStock}</span>
            </span>
          }
        />
      </FilterGroup>

      <FilterGroup title={t('catalog.panel.price')} activeCount={priceActive ? 1 : 0}>
        <PriceFilter key={priceKey} idPrefix={idPrefix} min={filters.min} max={filters.max} bounds={facets.price} onApply={onPrice} />
      </FilterGroup>

      {show('category') && facets.categories.length > 0 && (
        <FilterGroup title={t('catalog.panel.category')} activeCount={sel('category').length}>
          <OptionList group="category" idPrefix={`${idPrefix}-cat`} options={facets.categories} selected={sel('category')} onToggle={(v) => onToggle('category', v)} />
        </FilterGroup>
      )}

      {show('identity') && (
        <FilterGroup title={t('catalog.panel.identity')} activeCount={sel('identity').length}>
          <OptionList group="identity" idPrefix={`${idPrefix}-id`} options={facets.identity} selected={sel('identity')} onToggle={(v) => onToggle('identity', v)} />
          <p className="mt-2 text-caption text-brown-muted">{t('catalog.panel.identityNote')}</p>
        </FilterGroup>
      )}

      {show('region') && facets.regions.length > 0 && (
        <FilterGroup title={t('catalog.panel.region')} activeCount={sel('region').length}>
          <OptionList group="region" idPrefix={`${idPrefix}-reg`} options={facets.regions} selected={sel('region')} onToggle={(v) => onToggle('region', v)} />
        </FilterGroup>
      )}

      {show('craft') && facets.crafts.length > 0 && (
        <FilterGroup title={t('catalog.panel.craft')} activeCount={sel('craft').length} defaultOpen={false}>
          <OptionList group="craft" idPrefix={`${idPrefix}-craft`} options={facets.crafts} selected={sel('craft')} onToggle={(v) => onToggle('craft', v)} />
        </FilterGroup>
      )}

      {show('material') && facets.materials.length > 0 && (
        <FilterGroup title={t('catalog.panel.material')} activeCount={sel('material').length} defaultOpen={false}>
          <OptionList group="material" idPrefix={`${idPrefix}-mat`} options={facets.materials} selected={sel('material')} onToggle={(v) => onToggle('material', v)} />
        </FilterGroup>
      )}

      {show('seller') && facets.sellers.length > 0 && (
        <FilterGroup title={t('catalog.panel.seller')} activeCount={sel('seller').length} defaultOpen={false}>
          <OptionList group="seller" idPrefix={`${idPrefix}-sel`} options={facets.sellers} selected={sel('seller')} onToggle={(v) => onToggle('seller', v)} />
        </FilterGroup>
      )}
    </div>
  );
}
