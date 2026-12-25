import { Link } from 'react-router-dom';
import { Eye, Heart, ShoppingBag, Star } from 'lucide-react';
import { cn } from '../../lib/cn.js';
import { discountPercent } from '../../lib/format.js';
import CraftArt from '../art/CraftArt.jsx';
import Badge from '../ui/Badge.jsx';
import ImagePlaceholder from '../ui/ImagePlaceholder.jsx';
import PriceBlock from './PriceBlock.jsx';
import ProvenanceBadges from './ProvenanceBadges.jsx';
import { useT } from '../../i18n/useT.js';

/** Sample rating. Clearly marked as demo for sighted and screen-reader users. */
export function DemoRating({ rating, className }) {
  const t = useT();
  if (!rating) return null;
  return (
    <p className={cn('flex items-center gap-1 text-caption text-brown-muted', className)} title={t('product.rating.title')}>
      <Star className="size-3.5 fill-gold text-gold" aria-hidden="true" />
      <span aria-hidden="true">{rating.average.toFixed(1)} ({rating.count})</span>
      <span className="sr-only">
        {t('product.rating.sr', { average: rating.average.toFixed(1), count: rating.count })}
      </span>
    </p>
  );
}

/**
 * Image-first product card (PRD §18): consistent 4:5 image, title, seller/SHG attribution, price, demo rating,
 * optional offer/stock indicator and at most two verified classification badges. Detailed provenance is
 * reserved for the product page.
 *
 * Image order: real photo (`images[0]`) → generated `art` (craft pattern) → neutral placeholder.
 *
 * product: { slug, title, sellerName, pricePaise, comparePricePaise?, images?, art?, stockStatus?,
 *            isNew?, provenance?, rating?, placeholderTone? }
 */
export default function ProductCard({ product, wishlisted = false, onToggleWishlist, onAddToCart, onQuickView, className, priority = false }) {
  const t = useT();
  const { slug, title, sellerName, pricePaise, comparePricePaise, stockStatus, isNew, provenance, art, rating } = product;
  const image = product.image ?? product.images?.[0];
  const off = discountPercent(pricePaise, comparePricePaise);
  const outOfStock = stockStatus === 'out_of_stock';
  const href = `/products/${slug}`;

  return (
    <article className={cn('group relative flex h-full flex-col', className)}>
      <div className="relative overflow-hidden rounded-lg bg-brown-50 shadow-card">
        <Link to={href} className="block aspect-[4/5]" tabIndex={-1} aria-hidden="true">
          {image?.src ? (
            <img
              src={image.src}
              srcSet={image.srcSet}
              sizes="(min-width: 1024px) 20vw, (min-width: 640px) 30vw, 46vw"
              alt=""
              loading={priority ? 'eager' : 'lazy'}
              decoding="async"
              width={image.width ?? 800}
              height={image.height ?? 1000}
              style={image.focus ? { objectPosition: image.focus } : undefined}
              className={cn('size-full object-cover transition-transform duration-500 group-hover:scale-[1.04]', outOfStock && 'opacity-60')}
            />
          ) : art ? (
            <div className={cn('size-full transition-transform duration-500 group-hover:scale-[1.04]', outOfStock && 'opacity-60')}>
              <CraftArt pattern={art.pattern} palette={art.palette} decorative />
            </div>
          ) : (
            <ImagePlaceholder tone={product.placeholderTone} label={t('product.imagePlaceholder', { title })} />
          )}
        </Link>

        <div className="pointer-events-none absolute left-2 top-2 flex flex-col items-start gap-1">
          {isNew && <Badge tone="solid-green" size="sm">{t('product.new')}</Badge>}
          {off > 0 && <Badge tone="solid-gold" size="sm">{t('product.off', { percent: off })}</Badge>}
        </div>

        {onToggleWishlist && (
          <button
            type="button"
            onClick={() => onToggleWishlist(product)}
            aria-pressed={wishlisted}
            aria-label={wishlisted ? t('product.removeFromWishlist', { title }) : t('product.addToWishlist', { title })}
            className="absolute right-2 top-2 z-10 grid size-10 place-items-center rounded-full coarse:size-11 bg-white/95 text-brown shadow-card transition-all hover:scale-105 hover:text-pink"
          >
            <Heart className={cn('size-5 transition-colors', wishlisted && 'fill-pink text-pink')} aria-hidden="true" />
          </button>
        )}

        {onQuickView && (
          <button
            type="button"
            onClick={() => onQuickView(product)}
            aria-label={t('product.quickViewOf', { title })}
            className="absolute bottom-2 right-2 z-10 inline-flex size-11 items-center justify-center gap-1.5 rounded-full bg-white/95 text-caption sm:size-auto sm:min-h-9 sm:px-3 coarse:sm:min-h-tap font-medium text-brown shadow-card transition-all hover:bg-brown hover:text-ivory focus-visible:opacity-100 md:[@media(hover:hover)]:translate-y-1 md:[@media(hover:hover)]:opacity-0 md:[@media(hover:hover)]:group-hover:translate-y-0 md:[@media(hover:hover)]:group-hover:opacity-100 md:[@media(hover:hover)]:group-focus-within:translate-y-0 md:[@media(hover:hover)]:group-focus-within:opacity-100"
          >
            <Eye className="size-5 sm:size-4" aria-hidden="true" />
            <span className="hidden sm:inline">{t('product.quickView')}</span>
          </button>
        )}

        {outOfStock && (
          <span className="absolute inset-x-0 bottom-0 bg-brown/85 py-1.5 text-center text-caption font-medium text-ivory">{t('product.stock.out_of_stock')}</span>
        )}
      </div>

      <div className="mt-3 flex flex-1 flex-col gap-1">
        {sellerName && <p className="truncate text-caption text-brown-muted">{t('product.by', { name: sellerName })}</p>}
        <h3 className="text-body font-medium leading-snug text-brown">
          {/* The whole card is clickable via this link's stretched ::after. */}
          <Link to={href} className="line-clamp-2 after:absolute after:inset-0 after:content-[''] hover:text-pink">
            {title}
          </Link>
        </h3>
        <DemoRating rating={rating} />
        <PriceBlock pricePaise={pricePaise} comparePricePaise={comparePricePaise} />
        <ProvenanceBadges provenance={provenance} max={2} className="mt-1 flex flex-wrap gap-1.5" />
        {stockStatus === 'low_stock' && <p className="text-caption font-medium text-marigold-text">{t('product.stock.low_stock')}</p>}
        {stockStatus === 'made_to_order' && <p className="text-caption text-brown-muted">{t('product.stock.made_to_order')}</p>}
        <Link to={href} aria-label={t('product.viewDetailsOf', { title })} className="relative z-10 mt-0.5 w-fit rounded-sm text-caption font-medium text-pink underline underline-offset-4 hover:text-pink-600 coarse:-my-3.5 coarse:py-3.5">
          {t('product.viewDetails')}
        </Link>
      </div>

      {onAddToCart && !outOfStock && (
        <button
          type="button"
          onClick={() => onAddToCart(product)}
          className="relative z-10 mt-3 inline-flex min-h-10 shrink-0 items-center coarse:min-h-tap justify-center gap-2 rounded-md border border-pink px-3 text-small font-medium text-pink transition-colors hover:bg-pink hover:text-white"
        >
          <ShoppingBag className="size-4" aria-hidden="true" />
          {t('product.addToCart')}
        </button>
      )}
    </article>
  );
}
