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
import { useT } from '../../i18n/useT.js';

function WishlistCard({ item, product, onMove, onChoose, onRemove }) {
  const t = useT();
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
          aria-label={t('shop.wishlist.remove', { title })}
          className="absolute right-2 top-2 grid size-10 place-items-center coarse:size-11 rounded-full bg-white/95 text-pink shadow-card hover:bg-pink hover:text-white"
        >
          <Heart className="size-5 fill-current" aria-hidden="true" />
        </button>
        {outOfStock && <span className="absolute inset-x-0 bottom-0 bg-brown/85 py-1.5 text-center text-caption font-medium text-ivory">{gone ? t('shop.wishlist.gone') : t('shop.wishlist.outOfStock')}</span>}
      </div>

      <div className="mt-3 flex flex-1 flex-col gap-1">
        <p className="truncate text-caption text-brown-muted">{t('shop.by', { name: item.sellerName })}</p>
        <h3 className="text-body font-medium leading-snug text-brown">
          <Link to={href} className="block hover:text-pink coarse:-my-3 coarse:py-3"><span className="line-clamp-2">{title}</span></Link>
        </h3>
        {product && <DemoRating rating={product.rating} />}
        <PriceBlock pricePaise={product?.pricePaise ?? item.pricePaise} comparePricePaise={product?.comparePricePaise ?? item.comparePricePaise} />
      </div>

      <div className="mt-3">
        {gone ? (
          <Button variant="neutral" size="sm" fullWidth onClick={() => onRemove(item)}>{t('shop.wishlist.removeButton')}</Button>
        ) : outOfStock ? (
          <Button size="sm" fullWidth disabled>{t('shop.wishlist.outOfStock')}</Button>
        ) : needsChoice ? (
          <Button size="sm" variant="secondary" fullWidth onClick={() => onChoose(product)}>{t('shop.wishlist.chooseOptions')}</Button>
        ) : (
          <Button size="sm" fullWidth leftIcon={ShoppingBag} onClick={() => onMove(product)}>{t('shop.wishlist.moveToCart')}</Button>
        )}
      </div>
    </article>
  );
}

/** Wishlist page (/wishlist). Saved in this browser, or to the customer's account when signed in (live catalogue). */
export default function WishlistPage() {
  const t = useT();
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
    if (status === 'unavailable') { toast.error(t('shop.wishlist.unavailable'), { title: product.title }); return; }
    removeFromWishlist(product.id);
    toast.success(status === 'capped' ? t('shop.wishlist.movedCapped') : t('shop.wishlist.moved'), { title: product.title });
  }

  function moveAll() {
    const movable = items.map((i) => map.get(i.productId)).filter((p) => p && !p.variants?.length && !p.hasVariants && maxQuantityFor(p) > 0);
    movable.forEach((p) => { addToCart(p, 1); removeFromWishlist(p.id); });
    const skipped = items.length - movable.length;
    toast.success(`${t('shop.wishlist.movedAll', { count: movable.length })}${skipped ? ` ${t('shop.wishlist.skipped', { count: skipped })}` : ''}`);
  }

  function handleRemove(item) {
    removeFromWishlist(item.productId);
    toast.info(t('shop.wishlist.removed', { title: item.title }));
  }

  const description = items.length === 0 ? undefined : `${t('shop.wishlist.saved', { count: items.length })} ${onAccount ? t('shop.wishlist.onAccount') : t('shop.wishlist.inBrowser')}`;

  return (
    <>
      <PageMeta title={t('shop.wishlist.title')} noindex />
      <PageHeader title={t('shop.wishlist.title')} description={description} breadcrumbs={[{ label: t('nav.home'), to: '/' }, { label: t('shop.crumbs.wishlist') }]} />
      <div className="container-page py-8">
        {items.length === 0 ? (
          <EmptyState
            icon={Heart}
            title={t('shop.wishlist.emptyTitle')}
            description={t('shop.wishlist.emptyBody')}
            action={<Button as={Link} to="/shop">{t('common.browseShop')}</Button>}
          />
        ) : query.isError ? (
          <ErrorState title={t('shop.wishlist.loadError')} onRetry={() => query.refetch()} />
        ) : (
          <>
            <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
              <Button variant="secondary" size="sm" leftIcon={ShoppingBag} onClick={moveAll} disabled={query.isPending}>{t('shop.wishlist.moveAll')}</Button>
              <Button variant="ghost" size="sm" leftIcon={Trash2} onClick={() => setConfirmClear(true)}>{t('shop.wishlist.clear')}</Button>
            </div>
            {query.isPending ? (
              <ul className="grid grid-cols-2 gap-x-3 gap-y-8 md:grid-cols-3 md:gap-x-5 lg:grid-cols-4" aria-busy="true" aria-label={t('shop.wishlist.loading')}>
                {items.map((i) => <li key={i.productId}><ProductCardSkeleton /></li>)}
              </ul>
            ) : (
              <ul className="grid grid-cols-2 gap-x-3 gap-y-8 md:grid-cols-3 md:gap-x-5 lg:grid-cols-4" aria-label={t('shop.wishlist.itemsLabel')}>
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
        title={t('shop.wishlist.clearTitle')}
        message={t('shop.wishlist.clearBody', { count: items.length })}
        confirmLabel={t('shop.wishlist.clear')}
        onConfirm={() => { clearWishlist(); setConfirmClear(false); toast.info(t('shop.wishlist.cleared')); }}
        onCancel={() => setConfirmClear(false)}
      />
    </>
  );
}
