import { cn } from '../../lib/cn.js';
import { discountPercent, formatINR } from '../../lib/format.js';
import { useT } from '../../i18n/useT.js';

/** Price with optional struck-through compare price and a discount label. Values are paise. */
export default function PriceBlock({ pricePaise, comparePricePaise, size = 'md', className }) {
  const t = useT();
  const off = discountPercent(pricePaise, comparePricePaise);
  return (
    <p className={cn('flex flex-wrap items-baseline gap-x-2 gap-y-0.5', className)}>
      <span className={cn('font-semibold text-brown', size === 'lg' ? 'text-h3' : 'text-body')}>
        {formatINR(pricePaise)}
      </span>
      {off > 0 && (
        <>
          <span className="text-small text-brown-muted line-through">
            <span className="sr-only">{t('product.originalPrice')} </span>
            {formatINR(comparePricePaise)}
          </span>
          <span className="text-small font-medium text-leaf">{t('product.off', { percent: off })}</span>
        </>
      )}
    </p>
  );
}
