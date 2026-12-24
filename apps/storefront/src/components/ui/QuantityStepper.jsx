import { Minus, Plus } from 'lucide-react';
import { cn } from '../../lib/cn.js';
import { useT } from '../../i18n/useT.js';

/** Accessible − / + control. Clamps to [min, max]; announces the value via the output element. */
export default function QuantityStepper({ value, onChange, min = 1, max = 10, label: given, size = 'md', className }) {
  const t = useT();
  const label = given ?? t('common.quantity.label');
  // 44px buttons on touch screens, whatever the size.
  const dim = size === 'sm' ? 'size-8 coarse:size-11' : 'size-10 coarse:size-11';
  const btn = cn('grid place-items-center text-brown transition-colors hover:bg-brown-50 disabled:cursor-not-allowed disabled:opacity-40', dim);
  return (
    <div role="group" aria-label={label} className={cn('inline-flex items-center overflow-hidden rounded-md border border-brown/25 bg-white', className)}>
      <button type="button" className={btn} aria-label={t('common.quantity.decrease', { label: label.toLowerCase() })} disabled={value <= min} onClick={() => onChange(Math.max(min, value - 1))}>
        <Minus className="size-4" aria-hidden="true" />
      </button>
      <output aria-live="polite" className={cn('min-w-8 text-center text-small font-medium tabular-nums', size === 'sm' ? 'px-1' : 'px-2')}>
        {value}
      </output>
      <button type="button" className={btn} aria-label={t('common.quantity.increase', { label: label.toLowerCase() })} disabled={value >= max} onClick={() => onChange(Math.min(max, value + 1))}>
        <Plus className="size-4" aria-hidden="true" />
      </button>
    </div>
  );
}
