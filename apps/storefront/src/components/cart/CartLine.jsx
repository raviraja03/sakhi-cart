import { Link } from 'react-router-dom';
import { Trash2 } from 'lucide-react';
import { formatINR } from '../../lib/format.js';
import QuantityStepper from '../ui/QuantityStepper.jsx';
import LineThumb from './LineThumb.jsx';
import { useT } from '../../i18n/useT.js';

/** One row of the cart page: photo, details, variant, quantity, line total and remove. */
export default function CartLine({ line, product, onQuantity, onRemove }) {
  const t = useT();
  const atMax = line.quantity >= line.maxQuantity;
  const discounted = line.comparePricePaise && line.comparePricePaise > line.pricePaise;
  return (
    <li className="flex gap-4 py-5">
      <Link to={`/products/${line.slug}`} aria-hidden="true" tabIndex={-1} className="shrink-0">
        <LineThumb product={product} art={line.art} className="size-24 sm:size-28" />
      </Link>
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <Link to={`/products/${line.slug}`} className="block text-body font-medium text-brown hover:text-pink coarse:-my-3 coarse:py-3"><span className="line-clamp-2">{line.title}</span></Link>
            <p className="text-caption text-brown-muted">{t('cart.line.by', { name: line.sellerName })}</p>
            {line.variantLabel && <p className="mt-1 text-small font-medium text-brown">{line.variantLabel}</p>}
          </div>
          <button
            type="button"
            onClick={() => onRemove(line)}
            aria-label={t('cart.line.remove', { title: `${line.title}${line.variantLabel ? ` (${line.variantLabel})` : ''}` })}
            className="-mr-2 grid size-10 coarse:size-11 shrink-0 place-items-center rounded text-brown-muted hover:bg-brown-50 hover:text-pink"
          >
            <Trash2 className="size-[18px]" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
          <div>
            <QuantityStepper
              label={t('cart.line.quantityOf', { title: `${line.title}${line.variantLabel ? ` (${line.variantLabel})` : ''}` })}
              value={line.quantity}
              max={line.maxQuantity}
              onChange={(q) => onQuantity(line, q)}
            />
            {atMax && <p className="mt-1 text-caption text-marigold-text">{t('cart.line.maxQuantity')}</p>}
          </div>
          <div className="text-right">
            <p className="text-body font-semibold text-brown">{formatINR(line.pricePaise * line.quantity)}</p>
            <p className="text-caption text-brown-muted">
              {t('cart.line.each', { price: formatINR(line.pricePaise) })}
              {discounted && <span className="ml-1.5 line-through">{formatINR(line.comparePricePaise)}</span>}
            </p>
          </div>
        </div>
      </div>
    </li>
  );
}
