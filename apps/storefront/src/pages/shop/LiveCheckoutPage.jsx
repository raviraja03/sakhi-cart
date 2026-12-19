import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { AlertTriangle, Lock, ShoppingBag } from 'lucide-react';
import { indianStates } from '../../constants/india.js';
import { checkoutApi, newIdempotencyKey } from '../../data/api/shopApi.js';
import RequireAuth from '../../features/auth/RequireAuth.jsx';
import { useCartStore } from '../../features/cart/cartStore.js';
import { totalsFromServer } from '../../features/cart/useCartSummary.js';
import { payAgain, payWith } from '../../features/checkout/payOrder.js';
import { formatINR } from '../../lib/format.js';
import OrderSummary from '../../components/cart/OrderSummary.jsx';
import PageHeader from '../../components/layout/PageHeader.jsx';
import PageMeta from '../../components/layout/PageMeta.jsx';
import Button from '../../components/ui/Button.jsx';
import Checkbox from '../../components/ui/Checkbox.jsx';
import EmptyState from '../../components/ui/EmptyState.jsx';
import ErrorState from '../../components/ui/ErrorState.jsx';
import FormField from '../../components/ui/FormField.jsx';
import Input from '../../components/ui/Input.jsx';
import Select from '../../components/ui/Select.jsx';
import { Skeleton, TextSkeleton } from '../../components/ui/Skeleton.jsx';

/**
 * Checkout on the live store. Everything the customer pays is priced by the server: the quote shows it, placing the order
 * sends only the address and the total the customer saw (the server stops the order if its own total differs), and the
 * payment is confirmed by the server with Razorpay. An idempotency key per attempt makes a double click harmless.
 */
const addressSchema = z.object({
  fullName: z.string().trim().min(2, 'Enter the name of the person receiving the order.').max(120),
  phone: z.string().trim().regex(/^(\+91)?[6-9]\d{9}$/, 'Enter a 10-digit Indian mobile number.'),
  line1: z.string().trim().min(3, 'Enter the house number and street.').max(200),
  line2: z.string().trim().max(200).optional(),
  landmark: z.string().trim().max(120).optional(),
  city: z.string().trim().min(2, 'Enter the city or town.').max(80),
  state: z.string().refine((s) => indianStates.includes(s), 'Choose the state.'),
  pincode: z.string().regex(/^[1-9]\d{5}$/, 'Enter a 6-digit PIN code.'),
  save: z.boolean().optional(),
});
const EMPTY_ADDRESS = { fullName: '', phone: '', line1: '', line2: '', landmark: '', city: '', state: '', pincode: '', save: true };
const toApiAddress = ({ save: _s, ...a }) => ({ ...a, phone: a.phone.startsWith('+91') ? a.phone : `+91${a.phone}`, line2: a.line2 || null, landmark: a.landmark || null });

function Step({ number, title, children }) {
  return (
    <section aria-labelledby={`step-${number}`} className="rounded-lg border border-line bg-white p-5 shadow-card sm:p-6">
      <h2 id={`step-${number}`} className="flex items-center gap-3 text-h3">
        <span className="grid size-8 place-items-center rounded-full bg-pink text-small font-semibold text-white" aria-hidden="true">{number}</span>
        {title}
      </h2>
      <div className="mt-5">{children}</div>
    </section>
  );
}

const PROBLEM_TEXT = {
  PRICE_CHANGED: 'The total changed since you last saw it (a price or the delivery charge changed). Please check the new total and pay again.',
  CART_CHANGED: 'Some items in your cart changed. Please review your cart before paying.',
  OUT_OF_STOCK: 'Sorry, an item in your cart has just sold out. Please review your cart.',
  COUPON_INVALID: null, // the server's own reason is shown
  PAYMENTS_NOT_CONFIGURED: 'Online payments are not available right now. Please try again later.',
  EMPTY_CART: 'Your cart is empty.',
};

function Checkout() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const lines = useCartStore((s) => s.lines);
  const loadCart = useCartStore((s) => s.load);
  const addresses = useQuery({ queryKey: ['me', 'addresses'], queryFn: checkoutApi.addresses });
  const [choice, setChoice] = useState(null); // a saved address id, or 'new'
  const form = useForm({ resolver: zodResolver(addressSchema), defaultValues: EMPTY_ADDRESS, mode: 'onTouched' });
  const { register, handleSubmit, formState: { errors } } = form;
  const newPincode = useWatch({ control: form.control, name: 'pincode' });
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(null);
  const [placed, setPlaced] = useState(null); // an order placed but not paid yet
  const keyRef = useRef(null);

  const saved = useMemo(() => addresses.data ?? [], [addresses.data]);
  const selected = choice ?? (saved.find((a) => a.isDefault)?.id ?? saved[0]?.id ?? (addresses.isSuccess ? 'new' : null));
  const pincode = selected === 'new' ? (/^[1-9]\d{5}$/.test(newPincode ?? '') ? newPincode : undefined) : saved.find((a) => a.id === selected)?.pincode;

  const quote = useQuery({ queryKey: ['checkout', 'quote', pincode ?? null, lines.map((l) => `${l.lineId}:${l.quantity}`).join(',')], queryFn: () => checkoutApi.quote(pincode), enabled: !placed,
    // Once the order is placed the cart is emptied, which changes the key: keep showing what was ordered.
    placeholderData: keepPreviousData });
  useEffect(() => { loadCart?.().catch(() => {}); }, [loadCart]);

  async function addressForOrder() {
    if (selected !== 'new') return { id: selected };
    let values = null;
    await handleSubmit((v) => { values = v; })();
    if (!values) return null;
    if (values.save) {
      try {
        const savedAddress = await checkoutApi.saveAddress({ ...toApiAddress(values), isDefault: saved.length === 0 });
        queryClient.invalidateQueries({ queryKey: ['me', 'addresses'] });
        return { id: savedAddress.id };
      } catch {
        // Saving is a convenience; the order uses the address either way.
      }
    }
    return toApiAddress(values);
  }

  async function finishPayment(result, order) {
    if (result.outcome === 'confirmed') { navigate(`/account/orders/${order.id}?placed=1`, { replace: true }); return; }
    if (result.outcome === 'pending') { navigate(`/account/orders/${order.id}?pending=1`, { replace: true }); return; }
    setProblem(result.outcome === 'failed'
      ? { kind: 'payment', message: `${result.reason} No money was taken for this attempt. You can try again.` }
      : { kind: 'payment', message: 'The payment window was closed before paying. Your order is saved; you can pay now or later from your account.' });
  }

  async function handlePay() {
    setProblem(null);
    if (placed) {
      setBusy(true);
      try { await finishPayment(await payAgain(placed.id), placed); } catch (e) { setProblem({ kind: 'error', message: e.message }); } finally { setBusy(false); }
      return;
    }
    const address = await addressForOrder();
    if (!address) return;
    const total = quote.data?.pricing.totalMinor;
    if (!total) return;
    setBusy(true);
    keyRef.current ??= newIdempotencyKey();
    try {
      const res = await checkoutApi.place({ address, expectedTotalMinor: total }, keyRef.current);
      keyRef.current = null;
      setPlaced(res.order);
      loadCart?.().catch(() => {});
      if (!res.payment) {
        setProblem({ kind: 'payment', message: 'Your order is saved, but the payment could not start just now. Please try again.' });
        return;
      }
      await finishPayment(await payWith(res.order.id, res.payment), res.order);
    } catch (error) {
      // A network failure keeps the key, so trying again cannot create a second order.
      if (error.status && error.status < 500) keyRef.current = null;
      if (['CART_CHANGED', 'OUT_OF_STOCK'].includes(error.code)) loadCart?.().catch(() => {});
      if (error.code === 'PRICE_CHANGED') quote.refetch();
      setProblem({ kind: error.code === 'CART_CHANGED' || error.code === 'OUT_OF_STOCK' ? 'cart' : 'error', message: PROBLEM_TEXT[error.code] ?? error.message, issues: error.details?.issues ?? [] });
    } finally {
      setBusy(false);
    }
  }

  if (!placed && lines.length === 0 && quote.isError && quote.error?.code === 'EMPTY_CART') {
    return (
      <div className="container-page py-10">
        <EmptyState icon={ShoppingBag} title="Your cart is empty" description="Add something you love, then come back to check out." action={<Button as={Link} to="/shop">Browse the shop</Button>} />
      </div>
    );
  }

  const q = quote.data;
  const totals = q ? { ...totalsFromServer({ itemCount: q.items.filter((i) => i.buyable).reduce((n, i) => n + i.quantity, 0), subtotalMinor: q.pricing.subtotalMinor, discountMinor: q.pricing.discountMinor, shippingMinor: q.pricing.shippingMinor, shippingWaived: q.pricing.shippingWaived, freeShippingFromMinor: q.pricing.freeShippingFromMinor, totalMinor: q.pricing.totalMinor }, q.coupon), taxIncludedPaise: q.pricing.taxIncludedMinor, shippingNote: q.shipping?.serviceable ? `Delivery in about ${q.shipping.estimatedDays.min} to ${q.shipping.estimatedDays.max} days` : undefined } : null;

  return (
    <div className="container-page grid gap-8 py-8 lg:grid-cols-[minmax(0,1fr)_24rem] lg:gap-12">
      <div className="min-w-0 space-y-6">
        {problem && (
          <div role="alert" className="flex gap-3 rounded-lg border border-pink/40 bg-pink-50 p-4 text-small text-pink-600">
            <AlertTriangle className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
            <div>
              <p>{problem.message}</p>
              {problem.issues?.length > 0 && <ul className="mt-1 list-disc pl-5">{problem.issues.map((i) => <li key={i.variantId ?? i.title}>{i.title} {i.problem}</li>)}</ul>}
              {problem.kind === 'cart' && <Link to="/cart" className="mt-2 inline-block font-medium underline underline-offset-4">Review your cart</Link>}
              {placed && <Link to={`/account/orders/${placed.id}`} className="mt-2 ml-4 inline-block font-medium underline underline-offset-4">View order {placed.orderNumber}</Link>}
            </div>
          </div>
        )}

        <Step number={1} title="Delivery address">
          {addresses.isPending ? <TextSkeleton lines={3} /> : addresses.isError ? (
            <ErrorState title="We could not load your addresses" onRetry={() => addresses.refetch()} />
          ) : (
            <fieldset disabled={Boolean(placed)} className="space-y-3">
              <legend className="sr-only">Choose a delivery address</legend>
              {saved.map((a) => (
                <label key={a.id} className={`flex cursor-pointer gap-3 rounded-md border p-4 ${selected === a.id ? 'border-pink bg-pink-50/40' : 'border-line'}`}>
                  <input type="radio" name="address" value={a.id} checked={selected === a.id} onChange={() => setChoice(a.id)} className="mt-1 accent-pink" />
                  <span className="text-small text-ink">
                    <span className="block font-medium text-brown">{a.fullName}{a.label ? ` · ${a.label}` : ''}</span>
                    {a.line1}{a.line2 ? `, ${a.line2}` : ''}, {a.city}, {a.state} {a.pincode}
                    <span className="block text-brown-muted">{a.phone}</span>
                  </span>
                </label>
              ))}
              <label className={`flex cursor-pointer gap-3 rounded-md border p-4 ${selected === 'new' ? 'border-pink bg-pink-50/40' : 'border-line'}`}>
                <input type="radio" name="address" value="new" checked={selected === 'new'} onChange={() => setChoice('new')} className="mt-1 accent-pink" />
                <span className="text-small font-medium text-brown">{saved.length ? 'Deliver to a new address' : 'Add your delivery address'}</span>
              </label>
              {selected === 'new' && (
                <div className="grid gap-4 pt-2 sm:grid-cols-2">
                  <FormField label="Full name" required error={errors.fullName?.message}>{(f) => <Input autoComplete="name" {...f} {...register('fullName')} />}</FormField>
                  <FormField label="Mobile number" required hint="10-digit Indian mobile number" error={errors.phone?.message}>{(f) => <Input type="tel" inputMode="numeric" autoComplete="tel-national" {...f} {...register('phone')} />}</FormField>
                  <FormField label="House number and street" required className="sm:col-span-2" error={errors.line1?.message}>{(f) => <Input autoComplete="address-line1" {...f} {...register('line1')} />}</FormField>
                  <FormField label="Apartment, locality or area" error={errors.line2?.message}>{(f) => <Input autoComplete="address-line2" {...f} {...register('line2')} />}</FormField>
                  <FormField label="Landmark (optional)" error={errors.landmark?.message}>{(f) => <Input {...f} {...register('landmark')} />}</FormField>
                  <FormField label="City or town" required error={errors.city?.message}>{(f) => <Input autoComplete="address-level2" {...f} {...register('city')} />}</FormField>
                  <FormField label="State" required error={errors.state?.message}>
                    {(f) => (
                      <Select autoComplete="address-level1" {...f} {...register('state')}>
                        <option value="">Choose your state</option>
                        {indianStates.map((s) => <option key={s} value={s}>{s}</option>)}
                      </Select>
                    )}
                  </FormField>
                  <FormField label="PIN code" required error={errors.pincode?.message}>{(f) => <Input inputMode="numeric" autoComplete="postal-code" maxLength={6} {...f} {...register('pincode')} />}</FormField>
                  <div className="sm:col-span-2"><Checkbox label="Save this address to my account" {...register('save')} /></div>
                </div>
              )}
            </fieldset>
          )}
        </Step>

        <Step number={2} title="Pay securely">
          <p className="flex items-start gap-2 text-small text-ink">
            <Lock className="mt-0.5 size-4 shrink-0 text-leaf" aria-hidden="true" />
            Pay by UPI, debit or credit card, net banking or wallet in Razorpay&apos;s secure window. We never see your card or bank details.
          </p>
          {q?.shipping && !q.shipping.serviceable && <p role="alert" className="mt-3 text-small text-pink-600">{q.shipping.message}</p>}
          <Button size="lg" className="mt-5 w-full sm:w-auto" loading={busy} disabled={placed ? false : !q || !q.canPlaceOrder || quote.isFetching} onClick={handlePay}>
            {placed ? `Pay ${formatINR(placed.totalMinor)} now` : q ? `Pay ${formatINR(q.pricing.totalMinor)}` : 'Pay'}
          </Button>
          {placed && <p className="mt-3 text-caption text-brown-muted">Your order {placed.orderNumber} is saved and its items are held for you while you pay.</p>}
        </Step>
      </div>

      <aside aria-label="Order summary" className="space-y-4 self-start rounded-lg border border-line bg-white p-5 shadow-card lg:sticky lg:top-44">
        <h2 className="text-h3">Your order</h2>
        {quote.isPending ? <Skeleton className="h-48 w-full" /> : quote.isError ? (
          <ErrorState title="We could not price your order" onRetry={() => quote.refetch()} />
        ) : (
          <>
            <ul className="divide-y divide-line">
              {q.items.map((i) => (
                <li key={i.variantId} className="flex items-center gap-3 py-3 first:pt-0">
                  {i.imageUrl ? <img src={i.imageUrl} alt="" className="size-14 shrink-0 rounded-md object-cover" /> : <span className="size-14 shrink-0 rounded-md bg-brown-50" aria-hidden="true" />}
                  <div className="min-w-0 flex-1 text-small">
                    <p className="line-clamp-2 font-medium text-brown">{i.title}</p>
                    <p className="text-brown-muted">{i.variantTitle ? `${i.variantTitle} · ` : ''}Qty {i.quantity}{!i.buyable && <span className="ml-1 text-pink-600">· unavailable</span>}</p>
                  </div>
                  <p className="text-small font-medium">{formatINR(i.unitPriceMinor * i.quantity)}</p>
                </li>
              ))}
            </ul>
            {q.issues.length > 0 && <p role="alert" className="text-small text-pink-600">Some items cannot be ordered right now. <Link to="/cart" className="underline underline-offset-4">Review your cart</Link>.</p>}
            {q.coupon && !q.coupon.applied && <p className="text-small text-marigold-text">{q.coupon.code}: {q.coupon.message}</p>}
            <OrderSummary totals={totals} couponCode={q.coupon?.applied ? q.coupon.code : ''} />
          </>
        )}
      </aside>
    </div>
  );
}

export default function LiveCheckoutPage() {
  return (
    <>
      <PageMeta title="Checkout" noindex />
      <PageHeader title="Checkout" breadcrumbs={[{ label: 'Home', to: '/' }, { label: 'Cart', to: '/cart' }, { label: 'Checkout' }]} />
      <RequireAuth><Checkout /></RequireAuth>
    </>
  );
}
