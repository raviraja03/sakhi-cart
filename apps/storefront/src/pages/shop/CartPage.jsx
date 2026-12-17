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

/** Progress toward the free-shipping threshold (none is shown when the store has no threshold). */
function ShippingProgress({ totals, shipping }) {
  if (totals.itemCount === 0 || !shipping.freeAbovePaise) return null;
  const live = Boolean(totals.fromServer);
  const pct = Math.min(100, Math.round(((totals.subtotalPaise - (live ? totals.discountPaise : 0)) / shipping.freeAbovePaise) * 100));
  const unlocked = totals.shippingFree;
  const demo = live ? '' : ' (demo)';
  const word = live ? 'shipping' : 'estimated shipping';
  return (
    <div className="rounded-lg bg-ivory p-3">
      <p className="text-small text-brown">
        {unlocked
          ? (totals.shippingFreeReason === 'coupon' ? `Free ${word} applied with your coupon${demo}.` : `You have unlocked free ${word}${demo}.`)
          : <>Add <strong>{formatINR(totals.freeShippingRemainingPaise)}</strong> more for free {word}{demo}.</>}
      </p>
      <div role="progressbar" aria-label="Progress to free shipping" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} className="mt-2 h-2 overflow-hidden rounded-full bg-brown/10">
        <div className="h-full rounded-full bg-leaf transition-[width] duration-500" style={{ width: `${unlocked ? 100 : pct}%` }} />
      </div>
    </div>
  );
}

/** Cart page (/cart). */
export default function CartPage() {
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
    toast.info(`${line.title} was removed from your cart.`);
  }

  function handleApply(code) {
    applyCoupon(code);
    const result = evaluateCoupon(code, totals.subtotalPaise, coupons);
    if (result.status === 'applied') toast.success(`${result.code} applied. Your demo discount is shown below.`);
    else toast.info(result.message);
  }

  function handleClear() {
    clear();
    setConfirmClear(false);
    toast.info('Your cart has been cleared.');
  }

  if (lines.length === 0) {
    return (
      <>
        <PageMeta title="Your cart" noindex />
        <PageHeader title="Your cart" breadcrumbs={[{ label: 'Home', to: '/' }, { label: 'Cart' }]} />
        <div className="container-page py-10">
          <EmptyState
            icon={ShoppingBag}
            title="Your cart is empty"
            description="Discover handmade pieces from women makers across India and add your favourites."
            action={
              <>
                <Button as={Link} to="/shop">Continue shopping</Button>
                <Button as={Link} to="/wishlist" variant="secondary" leftIcon={Heart}>
                  View wishlist{wishlistCount > 0 ? ` (${wishlistCount})` : ''}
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
      <PageMeta title="Your cart" noindex />
      <PageHeader
        title="Your cart"
        description={`${totals.itemCount} ${totals.itemCount === 1 ? 'item' : 'items'} from ${new Set(lines.map((l) => l.sellerName)).size} ${new Set(lines.map((l) => l.sellerName)).size === 1 ? 'maker' : 'makers'}`}
        breadcrumbs={[{ label: 'Home', to: '/' }, { label: 'Cart' }]}
      />

      <div className="container-page grid gap-8 py-8 lg:grid-cols-[minmax(0,1fr)_24rem] lg:gap-12">
        <div className="min-w-0 space-y-5">
          {liveData ? (
            <p className="flex items-start gap-2 text-small text-brown-muted">
              <Info className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              Your cart is saved, and its prices and stock are checked again every time you open it and when you place your order.
            </p>
          ) : (
            <DemoNotice title="This is a demo cart">
              Prices, the shipping estimate and coupon codes are sample values. No payment is taken at any step.
            </DemoNotice>
          )}

          {changes.length > 0 && (
            <div role="status" className="flex gap-3 rounded-lg border border-gold/60 bg-gold-50 p-4 text-small text-brown">
              <Info className="mt-0.5 size-5 shrink-0 text-marigold-text" aria-hidden="true" />
              <div className="flex-1">
                <p className="font-semibold">Some items in your cart changed</p>
                <ul className="mt-1 list-disc pl-5">
                  {changes.map((n) => (
                    <li key={`${n.type}-${n.variantId}`}>
                      {n.type === 'price_changed'
                        ? <>{n.title}: the price is now {formatINR(n.toMinor)} (it was {formatINR(n.fromMinor)}).</>
                        : <>{n.title}: only {n.to} can be sent now, so the quantity was reduced from {n.from}.</>}
                    </li>
                  ))}
                </ul>
                <Button variant="link" size="sm" className="mt-2" onClick={dismissNotices}>OK</Button>
              </div>
            </div>
          )}

          {unavailable.length > 0 && (
            <div role="alert" className="flex gap-3 rounded-lg border border-pink/40 bg-pink-50 p-4 text-small text-pink-600">
              <TriangleAlert className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
              <div>
                <p className="font-semibold">Some items are no longer available</p>
                <p>Please remove {unavailable.map((l) => l.title).join(', ')} to continue to checkout.</p>
              </div>
            </div>
          )}

          <ul className="divide-y divide-line rounded-lg border border-line bg-white px-4 sm:px-5" aria-label="Cart items">
            {lines.map((line) => (
              <CartLine key={line.lineId} line={line} product={products.get(line.productId)} onQuantity={(l, q) => setQuantity(l.lineId, q)} onRemove={handleRemove} />
            ))}
          </ul>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <Button as={Link} to="/shop" variant="ghost">Continue shopping</Button>
            <Button variant="neutral" size="sm" onClick={() => setConfirmClear(true)}>Clear cart</Button>
          </div>
        </div>

        <aside aria-label="Cart summary" className="space-y-5 self-start rounded-lg border border-line bg-white p-5 shadow-card lg:sticky lg:top-44">
          <h2 className="text-h3">Summary</h2>
          <ShippingProgress totals={totals} shipping={shipping} />
          {liveData ? (
            <LiveCouponForm />
          ) : config.isPending ? (
            <Skeleton className="h-24 w-full" />
          ) : config.isError ? (
            <p role="alert" className="text-small text-pink-600">Coupons could not be loaded right now. You can still continue.</p>
          ) : (
            <CouponForm couponCode={couponCode} evaluation={totals.coupon} coupons={coupons} subtotalPaise={totals.subtotalPaise} onApply={handleApply} onRemove={removeCoupon} />
          )}
          <OrderSummary totals={totals} couponCode={totals.coupon.status === 'applied' ? totals.coupon.code : ''} />
          <Button as={Link} to="/checkout" size="lg" fullWidth rightIcon={ArrowRight} aria-disabled={unavailable.length > 0 || undefined} onClick={(e) => unavailable.length > 0 && e.preventDefault()}>
            {liveData ? 'Proceed to checkout' : 'Proceed to checkout (demo)'}
          </Button>
          <p className="text-center text-caption text-brown-muted">
            {liveData ? 'Pay securely by UPI, card, net banking or wallet through Razorpay.' : 'No payment is taken. You will place a demo order on the next page.'}
          </p>
        </aside>
      </div>

      <ConfirmDialog
        open={confirmClear}
        title="Clear your cart?"
        message={`This removes all ${totals.itemCount} items and any coupon from your cart.`}
        confirmLabel="Clear cart"
        onConfirm={handleClear}
        onCancel={() => setConfirmClear(false)}
      />
    </>
  );
}
