import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Heart, Info, ShoppingBag, TriangleAlert } from 'lucide-react';
import { useCartStore } from '../../features/cart/cartStore.js';
import { evaluateCoupon } from '../../features/cart/pricing.js';
import { useCartSummary } from '../../features/cart/useCartSummary.js';
import { selectWishlistCount, useWishlistStore } from '../../features/wishlist/wishlistStore.js';
import { useProductMap } from '../../hooks/useProductMap.js';
import { formatINR } from '../../lib/format.js';
import CartLine from '../../components/cart/CartLine.jsx';
import CouponForm from '../../components/cart/CouponForm.jsx';
import LiveCouponForm from '../../components/cart/LiveCouponForm.jsx';
import { liveData } from '../../data/api/source.js';
import OrderSummary from '../../components/cart/OrderSummary.jsx';
import DemoNotice from '../../components/layout/DemoNotice.jsx';
import PageHeader from '../../components/layout/PageHeader.jsx';
import PageMeta from '../../components/layout/PageMeta.jsx';
import Button from '../../components/ui/Button.jsx';
import ConfirmDialog from '../../components/ui/ConfirmDialog.jsx';
import EmptyState from '../../components/ui/EmptyState.jsx';
import { Skeleton } from '../../components/ui/Skeleton.jsx';
import { useToast } from '../../components/ui/toast/useToast.js';
import { useT } from '../../i18n/useT.js';

/** Progress toward the free-shipping threshold (none is shown when the store has no threshold). */
function ShippingProgress({ totals, shipping }) {
  const t = useT();
  if (totals.itemCount === 0 || !shipping.freeAbovePaise) return null;
  const live = Boolean(totals.fromServer);
  const pct = Math.min(100, Math.round(((totals.subtotalPaise - (live ? totals.discountPaise : 0)) / shipping.freeAbovePaise) * 100));
  const unlocked = totals.shippingFree;
  const k = (name) => `shop.cart.${name}${live ? '' : 'Demo'}`;
  return (
    <div className="rounded-lg bg-ivory p-3">
      <p className="text-small text-brown">
        {unlocked
          ? (totals.shippingFreeReason === 'coupon' ? t(k('freeWithCoupon')) : t(k('unlocked')))
          : t.rich(k('addMore'), { b: (s) => <strong>{s}</strong> }, { amount: formatINR(totals.freeShippingRemainingPaise) })}
      </p>
      <div role="progressbar" aria-label={t('shop.cart.progressLabel')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} className="mt-2 h-2 overflow-hidden rounded-full bg-brown/10">
        <div className="h-full rounded-full bg-leaf transition-[width] duration-500" style={{ width: `${unlocked ? 100 : pct}%` }} />
      </div>
    </div>
  );
}

/** Cart page (/cart). */
export default function CartPage() {
  const t = useT();
  const toast = useToast();
  const { lines, couponCode, totals, config, coupons, shipping } = useCartSummary();
  const setQuantity = useCartStore((s) => s.setQuantity);
  const remove = useCartStore((s) => s.remove);
  const clear = useCartStore((s) => s.clear);
  const applyCoupon = useCartStore((s) => s.applyCoupon);
  const removeCoupon = useCartStore((s) => s.removeCoupon);
  const notices = useCartStore((s) => s.notices);
  const dismissNotices = useCartStore((s) => s.dismissNotices);
  const wishlistCount = useWishlistStore(selectWishlistCount);
  const productIds = useMemo(() => lines.map((l) => l.productId), [lines]);
  const { map: products, query: productsQuery } = useProductMap(productIds);
  const [confirmClear, setConfirmClear] = useState(false);
  // Live catalogue: re-check prices and stock with the server each time the cart page opens.
  useEffect(() => { useCartStore.getState().load?.().catch(() => {}); }, []);

  // Items that cannot be bought now: the server says so for each line (live catalogue); with the demo data the current
  // catalogue is checked.
  const serverChecked = lines.some((l) => l.status);
  const unavailable = serverChecked
    ? lines.filter((l) => l.status !== 'available')
    : productsQuery.isSuccess
      ? lines.filter((l) => !products.has(l.productId) || products.get(l.productId).stockStatus === 'out_of_stock')
      : [];
  const changes = (notices ?? []).filter((n) => n.type === 'price_changed' || n.type === 'quantity_reduced');

  function handleRemove(line) {
    remove(line.lineId);
    toast.info(t('shop.cart.removed', { title: line.title }));
  }

  function handleApply(code) {
    applyCoupon(code);
    const result = evaluateCoupon(code, totals.subtotalPaise, coupons);
    if (result.status === 'applied') toast.success(t('shop.cart.couponApplied', { code: result.code }));
    else if (result.status === 'below-minimum') toast.info(t('cart.coupon.belowMin', { amount: formatINR(result.shortfallPaise), code: result.code }));
    else toast.info(t('cart.coupon.invalid', { code: result.code }));
  }

  function handleClear() {
    clear();
    setConfirmClear(false);
    toast.info(t('shop.cart.cleared'));
  }

  if (lines.length === 0) {
    return (
      <>
        <PageMeta title={t('shop.cart.title')} noindex />
        <PageHeader title={t('shop.cart.title')} breadcrumbs={[{ label: t('nav.home'), to: '/' }, { label: t('shop.crumbs.cart') }]} />
        <div className="container-page py-10">
          <EmptyState
            icon={ShoppingBag}
            title={t('cart.drawer.emptyTitle')}
            description={t('shop.cart.emptyBody')}
            action={
              <>
                <Button as={Link} to="/shop">{t('shop.continueShopping')}</Button>
                <Button as={Link} to="/wishlist" variant="secondary" leftIcon={Heart}>
                  {wishlistCount > 0 ? t('shop.cart.viewWishlistCount', { count: wishlistCount }) : t('shop.cart.viewWishlist')}
                </Button>
              </>
            }
          />
        </div>
      </>
    );
  }

  return (
    <>
      <PageMeta title={t('shop.cart.title')} noindex />
      <PageHeader
        title={t('shop.cart.title')}
        description={t('shop.cart.description', { items: t('common.items', { count: totals.itemCount }), count: new Set(lines.map((l) => l.sellerName)).size })}
        breadcrumbs={[{ label: t('nav.home'), to: '/' }, { label: t('shop.crumbs.cart') }]}
      />

      <div className="container-page grid grid-cols-[minmax(0,1fr)] gap-8 py-8 lg:grid-cols-[minmax(0,1fr)_24rem] lg:gap-12">
        <div className="min-w-0 space-y-5">
          {/* Phones and tablets: the total and the checkout link at the top, so they need not scroll past every item and
              the coupon form. Same total and same link as the summary below (which stays the full breakdown). */}
          <div className="flex items-center justify-between gap-3 rounded-lg border border-line bg-white p-4 shadow-card lg:hidden">
            <div className="min-w-0">
              <p className="text-caption text-brown-muted">{t('shop.cart.quickTotal', { items: t('common.items', { count: totals.itemCount }) })}</p>
              <p className="text-h4 font-semibold text-brown">{formatINR(totals.totalPaise)}</p>
            </div>
            <Button as={Link} to="/checkout" rightIcon={ArrowRight} className="shrink-0" aria-disabled={unavailable.length > 0 || undefined} onClick={(e) => unavailable.length > 0 && e.preventDefault()}>
              {t('shop.cart.quickCheckout')}
            </Button>
          </div>

          {liveData ? (
            <p className="flex items-start gap-2 text-small text-brown-muted">
              <Info className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              {t('shop.cart.liveNote')}
            </p>
          ) : (
            <DemoNotice title={t('shop.cart.demoTitle')}>
              {t('shop.cart.demoBody')}
            </DemoNotice>
          )}

          {changes.length > 0 && (
            <div role="status" className="flex gap-3 rounded-lg border border-gold/60 bg-gold-50 p-4 text-small text-brown">
              <Info className="mt-0.5 size-5 shrink-0 text-marigold-text" aria-hidden="true" />
              <div className="flex-1">
                <p className="font-semibold">{t('shop.cart.changedTitle')}</p>
                <ul className="mt-1 list-disc pl-5">
                  {changes.map((n) => (
                    <li key={`${n.type}-${n.variantId}`}>
                      {n.type === 'price_changed'
                        ? t('shop.cart.priceChanged', { title: n.title, to: formatINR(n.toMinor), from: formatINR(n.fromMinor) })
                        : t('shop.cart.quantityReduced', { title: n.title, to: n.to, from: n.from })}
                    </li>
                  ))}
                </ul>
                <Button variant="link" size="sm" className="mt-2" onClick={dismissNotices}>{t('shop.cart.ok')}</Button>
              </div>
            </div>
          )}

          {unavailable.length > 0 && (
            <div role="alert" className="flex gap-3 rounded-lg border border-pink/40 bg-pink-50 p-4 text-small text-pink-600">
              <TriangleAlert className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
              <div>
                <p className="font-semibold">{t('shop.cart.unavailableTitle')}</p>
                <p>{t('shop.cart.unavailableBody', { titles: unavailable.map((l) => l.title).join(', ') })}</p>
              </div>
            </div>
          )}

          <ul className="divide-y divide-line rounded-lg border border-line bg-white px-4 sm:px-5" aria-label={t('shop.cart.itemsLabel')}>
            {lines.map((line) => (
              <CartLine key={line.lineId} line={line} product={products.get(line.productId)} onQuantity={(l, q) => setQuantity(l.lineId, q)} onRemove={handleRemove} />
            ))}
          </ul>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <Button as={Link} to="/shop" variant="ghost">{t('shop.continueShopping')}</Button>
            <Button variant="neutral" size="sm" onClick={() => setConfirmClear(true)}>{t('shop.cart.clear')}</Button>
          </div>
        </div>

        <aside aria-label={t('shop.cart.summaryLabel')} className="space-y-5 self-start rounded-lg border border-line bg-white p-5 shadow-card lg:sticky lg:top-44">
          <h2 className="text-h3">{t('shop.cart.summary')}</h2>
          <ShippingProgress totals={totals} shipping={shipping} />
          {liveData ? (
            <LiveCouponForm />
          ) : config.isPending ? (
            <Skeleton className="h-24 w-full" />
          ) : config.isError ? (
            <p role="alert" className="text-small text-pink-600">{t('shop.cart.couponsError')}</p>
          ) : (
            <CouponForm couponCode={couponCode} evaluation={totals.coupon} coupons={coupons} subtotalPaise={totals.subtotalPaise} onApply={handleApply} onRemove={removeCoupon} />
          )}
          <OrderSummary totals={totals} couponCode={totals.coupon.status === 'applied' ? totals.coupon.code : ''} />
          <Button as={Link} to="/checkout" size="lg" fullWidth rightIcon={ArrowRight} aria-disabled={unavailable.length > 0 || undefined} onClick={(e) => unavailable.length > 0 && e.preventDefault()}>
            {liveData ? t('shop.cart.proceed') : t('shop.cart.proceedDemo')}
          </Button>
          <p className="text-center text-caption text-brown-muted">
            {liveData ? t('shop.cart.payNote') : t('shop.cart.payNoteDemo')}
          </p>
        </aside>
      </div>

      <ConfirmDialog
        open={confirmClear}
        title={t('shop.cart.clearTitle')}
        message={t('shop.cart.clearBody', { count: totals.itemCount })}
        confirmLabel={t('shop.cart.clear')}
        onConfirm={handleClear}
        onCancel={() => setConfirmClear(false)}
      />
    </>
  );
}
