import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Heart, ShoppingBag, Trash2 } from 'lucide-react';
import { useCartStore } from '../../features/cart/cartStore.js';
import { maxQuantityFor } from '../../features/cart/cartLogic.js';
import { useQuickView } from '../../features/shop/QuickViewContext.js';
import { useWishlistStore } from '../../features/wishlist/wishlistStore.js';
import { useProductMap } from '../../hooks/useProductMap.js';
import { cn } from '../../lib/cn.js';
import CraftArt from '../../components/art/CraftArt.jsx';
import PageHeader from '../../components/layout/PageHeader.jsx';
import PageMeta from '../../components/layout/PageMeta.jsx';
import PriceBlock from '../../components/product/PriceBlock.jsx';
import { DemoRating } from '../../components/product/ProductCard.jsx';
import Button from '../../components/ui/Button.jsx';
import ConfirmDialog from '../../components/ui/ConfirmDialog.jsx';
import EmptyState from '../../components/ui/EmptyState.jsx';
import ErrorState from '../../components/ui/ErrorState.jsx';
import { ProductCardSkeleton } from '../../components/ui/Skeleton.jsx';
import { useToast } from '../../components/ui/toast/useToast.js';

function WishlistCard({ item, product, onMove, onChoose, onRemove }) {
  const gone = !product;
  const image = product?.images?.[0];
  const outOfStock = gone || maxQuantityFor(product) === 0;
  const needsChoice = !gone && (product.variants?.length > 0 || Boolean(product.hasVariants));
  const href = `/products/${item.slug}`;
  const title = product?.title ?? item.title;

  return (
    <article className="relative flex h-full flex-col">
      <div className="relative overflow-hidden rounded-lg bg-brown-50 shadow-card">
        <Link to={href} className="block aspect-[4/5]" tabIndex={-1} aria-hidden="true">
          {image?.src ? (
            <img src={image.src} srcSet={image.srcSet} sizes="(min-width: 1024px) 22vw, 46vw" alt="" loading="lazy" style={image.focus ? { objectPosition: image.focus } : undefined} className={cn('size-full object-cover', outOfStock && 'opacity-60')} />
          ) : (
            <div className={cn('size-full', outOfStock && 'opacity-60')}><CraftArt pattern={(product?.art ?? item.art)?.pattern} palette={(product?.art ?? item.art)?.palette} decorative /></div>
          )}
        </Link>
        <button
          type="button"
          onClick={() => onRemove(item)}
          aria-label={`Remove ${title} from wishlist`}
          className="absolute right-2 top-2 grid size-10 place-items-center rounded-full bg-white/95 text-pink shadow-card hover:bg-pink hover:text-white"
        >
          <Heart className="size-5 fill-current" aria-hidden="true" />
        </button>
        {outOfStock && <span className="absolute inset-x-0 bottom-0 bg-brown/85 py-1.5 text-center text-caption font-medium text-ivory">{gone ? 'No longer available' : 'Out of stock'}</span>}
      </div>

      <div className="mt-3 flex flex-1 flex-col gap-1">
        <p className="truncate text-caption text-brown-muted">by {item.sellerName}</p>
        <h3 className="text-body font-medium leading-snug text-brown">
          <Link to={href} className="line-clamp-2 hover:text-pink">{title}</Link>
        </h3>
        {product && <DemoRating rating={product.rating} />}
        <PriceBlock pricePaise={product?.pricePaise ?? item.pricePaise} comparePricePaise={product?.comparePricePaise ?? item.comparePricePaise} />
      </div>

      <div className="mt-3">
        {gone ? (
          <Button variant="neutral" size="sm" fullWidth onClick={() => onRemove(item)}>Remove from wishlist</Button>
        ) : outOfStock ? (
          <Button size="sm" fullWidth disabled>Out of stock</Button>
        ) : needsChoice ? (
          <Button size="sm" variant="secondary" fullWidth onClick={() => onChoose(product)}>Choose options</Button>
        ) : (
          <Button size="sm" fullWidth leftIcon={ShoppingBag} onClick={() => onMove(product)}>Move to cart</Button>
        )}
      </div>
    </article>
  );
}

/** Wishlist page (/wishlist). Saved in this browser, or to the customer's account when signed in (live catalogue). */
export default function WishlistPage() {
  const toast = useToast();
  const items = useWishlistStore((s) => s.items);
  const removeFromWishlist = useWishlistStore((s) => s.remove);
  const clearWishlist = useWishlistStore((s) => s.clear);
  const onAccount = useWishlistStore((s) => s.remote);
  const addToCart = useCartStore((s) => s.add);
  const { open: openQuickView } = useQuickView();
  const ids = useMemo(() => items.map((i) => i.productId), [items]);
  const { map, query } = useProductMap(ids);
  const [confirmClear, setConfirmClear] = useState(false);

  /** Adds to the cart, then takes it off the wishlist: a true "move". */
  function moveToCart(product) {
    const status = addToCart(product, 1);
    if (status === 'unavailable') { toast.error('This item is out of stock right now.', { title: product.title }); return; }
    removeFromWishlist(product.id);
    toast.success(status === 'capped' ? 'Moved to your cart (maximum quantity reached).' : 'Moved to your cart.', { title: product.title });
  }

  function moveAll() {
    const movable = items.map((i) => map.get(i.productId)).filter((p) => p && !p.variants?.length && !p.hasVariants && maxQuantityFor(p) > 0);
    movable.forEach((p) => { addToCart(p, 1); removeFromWishlist(p.id); });
    const skipped = items.length - movable.length;
    toast.success(`${movable.length} ${movable.length === 1 ? 'item' : 'items'} moved to your cart.${skipped ? ` ${skipped} need your attention (options or availability).` : ''}`);
  }

  function handleRemove(item) {
    removeFromWishlist(item.productId);
    toast.info(`${item.title} was removed from your wishlist.`);
  }

  const description = items.length === 0 ? undefined : `${items.length} saved ${items.length === 1 ? 'piece' : 'pieces'}. ${onAccount ? 'Saved to your account.' : 'Saved in this browser only.'}`;

  return (
    <>
      <PageMeta title="Your wishlist" noindex />
      <PageHeader title="Your wishlist" description={description} breadcrumbs={[{ label: 'Home', to: '/' }, { label: 'Wishlist' }]} />
      <div className="container-page py-8">
        {items.length === 0 ? (
          <EmptyState
            icon={Heart}
            title="Your wishlist is empty"
            description="Tap the heart on any product to save it here for later."
            action={<Button as={Link} to="/shop">Browse the shop</Button>}
          />
        ) : query.isError ? (
          <ErrorState title="We could not load your wishlist" onRetry={() => query.refetch()} />
        ) : (
          <>
            <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
              <Button variant="secondary" size="sm" leftIcon={ShoppingBag} onClick={moveAll} disabled={query.isPending}>Move all available to cart</Button>
              <Button variant="ghost" size="sm" leftIcon={Trash2} onClick={() => setConfirmClear(true)}>Clear wishlist</Button>
            </div>
            {query.isPending ? (
              <ul className="grid grid-cols-2 gap-x-3 gap-y-8 md:grid-cols-3 md:gap-x-5 lg:grid-cols-4" aria-busy="true" aria-label="Loading wishlist">
                {items.map((i) => <li key={i.productId}><ProductCardSkeleton /></li>)}
              </ul>
            ) : (
              <ul className="grid grid-cols-2 gap-x-3 gap-y-8 md:grid-cols-3 md:gap-x-5 lg:grid-cols-4" aria-label="Wishlist items">
                {items.map((item) => (
                  <li key={item.productId}>
                    <WishlistCard item={item} product={map.get(item.productId)} onMove={moveToCart} onChoose={openQuickView} onRemove={handleRemove} />
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>

      <ConfirmDialog
        open={confirmClear}
        title="Clear your wishlist?"
        message={`This removes all ${items.length} saved pieces.`}
        confirmLabel="Clear wishlist"
        onConfirm={() => { clearWishlist(); setConfirmClear(false); toast.info('Your wishlist has been cleared.'); }}
        onCancel={() => setConfirmClear(false)}
      />
    </>
  );
}
