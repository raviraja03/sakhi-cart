import { Link } from 'react-router-dom';
import { Eye, Heart, ShoppingBag, Star } from 'lucide-react';
import { cn } from '../../lib/cn.js';
import { discountPercent } from '../../lib/format.js';
import CraftArt from '../art/CraftArt.jsx';
import Badge from '../ui/Badge.jsx';
import ImagePlaceholder from '../ui/ImagePlaceholder.jsx';
import PriceBlock from './PriceBlock.jsx';
import ProvenanceBadges from './ProvenanceBadges.jsx';

/** Sample rating. Clearly marked as demo for sighted and screen-reader users. */
export function DemoRating({ rating, className }) {
  if (!rating) return null;
  return (
    <p className={cn('flex items-center gap-1 text-caption text-brown-muted', className)} title="Sample rating (demo data)">
      <Star className="size-3.5 fill-gold text-gold" aria-hidden="true" />
      <span aria-hidden="true">{rating.average.toFixed(1)} ({rating.count})</span>
      <span className="sr-only">
        Sample rating {rating.average.toFixed(1)} out of 5 from {rating.count} sample reviews (demo data)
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
            <ImagePlaceholder tone={product.placeholderTone} label={`${title} — image placeholder`} />
          )}
        </Link>

        <div className="pointer-events-none absolute left-2 top-2 flex flex-col items-start gap-1">
          {isNew && <Badge tone="solid-green" size="sm">New</Badge>}
          {off > 0 && <Badge tone="solid-gold" size="sm">{off}% off</Badge>}
        </div>

        {onToggleWishlist && (
          <button
            type="button"
            onClick={() => onToggleWishlist(product)}
            aria-pressed={wishlisted}
            aria-label={wishlisted ? `Remove ${title} from wishlist` : `Add ${title} to wishlist`}
            className="absolute right-2 top-2 z-10 grid size-10 place-items-center rounded-full bg-white/95 text-brown shadow-card transition-all hover:scale-105 hover:text-pink"
          >
            <Heart className={cn('size-5 transition-colors', wishlisted && 'fill-pink text-pink')} aria-hidden="true" />
          </button>
        )}

        {onQuickView && (
          <button
            type="button"
            onClick={() => onQuickView(product)}
            aria-label={`Quick view: ${title}`}
            className="absolute bottom-2 right-2 z-10 inline-flex min-h-9 items-center gap-1.5 rounded-full bg-white/95 px-3 text-caption font-medium text-brown shadow-card transition-all hover:bg-brown hover:text-ivory focus-visible:opacity-100 md:translate-y-1 md:opacity-0 md:group-hover:translate-y-0 md:group-hover:opacity-100"
          >
            <Eye className="size-4" aria-hidden="true" />
            Quick view
          </button>
        )}

        {outOfStock && (
          <span className="absolute inset-x-0 bottom-0 bg-brown/85 py-1.5 text-center text-caption font-medium text-ivory">Out of stock</span>
        )}
      </div>

      <div className="mt-3 flex flex-1 flex-col gap-1">
        {sellerName && <p className="truncate text-caption text-brown-muted">by {sellerName}</p>}
        <h3 className="text-body font-medium leading-snug text-brown">
          {/* The whole card is clickable via this link's stretched ::after. */}
          <Link to={href} className="line-clamp-2 after:absolute after:inset-0 after:content-[''] hover:text-pink">
            {title}
          </Link>
        </h3>
        <DemoRating rating={rating} />
        <PriceBlock pricePaise={pricePaise} comparePricePaise={comparePricePaise} />
        <ProvenanceBadges provenance={provenance} max={2} className="mt-1 flex flex-wrap gap-1.5" />
        {stockStatus === 'low_stock' && <p className="text-caption font-medium text-marigold-text">Only a few left</p>}
        {stockStatus === 'made_to_order' && <p className="text-caption text-brown-muted">Made to order</p>}
        <Link to={href} aria-label={`View details: ${title}`} className="relative z-10 mt-0.5 w-fit rounded-sm text-caption font-medium text-pink underline underline-offset-4 hover:text-pink-600">
          View details
        </Link>
      </div>

      {onAddToCart && !outOfStock && (
        <button
          type="button"
          onClick={() => onAddToCart(product)}
          className="relative z-10 mt-3 inline-flex min-h-10 shrink-0 items-center justify-center gap-2 rounded-md border border-pink px-3 text-small font-medium text-pink transition-colors hover:bg-pink hover:text-white"
        >
          <ShoppingBag className="size-4" aria-hidden="true" />
          Add to cart
        </button>
      )}
    </article>
  );
}
