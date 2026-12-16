import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { AlertTriangle, ShoppingBag } from 'lucide-react';
import { indianStates } from '../../constants/india.js';
import { placeDemoOrder } from '../../data/api/checkout.js';
import { ApiError } from '../../data/api/client.js';
import { useCartStore } from '../../features/cart/cartStore.js';
import { useCartSummary } from '../../features/cart/useCartSummary.js';
import { checkoutDefaults, checkoutSchema } from '../../features/checkout/schema.js';
import { useOrderStore } from '../../features/orders/orderStore.js';
import { useProductMap } from '../../hooks/useProductMap.js';
import { formatINR } from '../../lib/format.js';
import LineThumb from '../../components/cart/LineThumb.jsx';
import OrderSummary from '../../components/cart/OrderSummary.jsx';
import DemoNotice from '../../components/layout/DemoNotice.jsx';
import PageHeader from '../../components/layout/PageHeader.jsx';
import PageMeta from '../../components/layout/PageMeta.jsx';
import Button from '../../components/ui/Button.jsx';
import Checkbox from '../../components/ui/Checkbox.jsx';
import EmptyState from '../../components/ui/EmptyState.jsx';
import FormField from '../../components/ui/FormField.jsx';
import Input from '../../components/ui/Input.jsx';
import Select from '../../components/ui/Select.jsx';
import { Skeleton } from '../../components/ui/Skeleton.jsx';
import { useToast } from '../../components/ui/toast/useToast.js';

const newKey = () => globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`;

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

/**
 * Demo checkout (/checkout). It collects contact and delivery details and a payment-method CHOICE, then places a
 * DEMO order. It never asks for card, UPI or bank details, never takes payment, and never reports a payment as made.
 */
export default function CheckoutPage() {
  const navigate = useNavigate();
  const toast = useToast();
  const { lines, couponCode, totals, config } = useCartSummary();
  const clearCart = useCartStore((s) => s.clear);
  const saveOrder = useOrderStore((s) => s.save);
  const ids = useMemo(() => lines.map((l) => l.productId), [lines]);
  const { map: products } = useProductMap(ids);
  const paymentMethods = config.data?.paymentMethods ?? [];

  // One key per checkout session: submitting twice can only ever produce one order.
  const [idempotencyKey] = useState(newKey);
  const [problem, setProblem] = useState(null);

  const form = useForm({ resolver: zodResolver(checkoutSchema), defaultValues: checkoutDefaults, mode: 'onTouched' });
  const { register, handleSubmit, setError, formState: { errors } } = form;

  const mutation = useMutation({
    mutationFn: placeDemoOrder,
    onSuccess: (order) => {
      saveOrder(order);
      clearCart();
      toast.success('Demo order recorded. No payment was taken.', { title: order.number });
      navigate(`/order-confirmation/${order.id}`, { replace: true });
    },
    onError: (error) => {
      if (error instanceof ApiError && error.code === 'VALIDATION_ERROR') {
        Object.entries(error.details?.fields ?? {}).forEach(([field, message]) => setError(field, { message }));
        setProblem({ kind: 'validation', message: error.message });
      } else if (error instanceof ApiError && error.code === 'CART_CHANGED') {
        setProblem({ kind: 'cart', message: error.message, issues: error.details?.issues ?? [] });
        // Live catalogue: show the server's current cart (re-checked prices and stock) behind the message.
        useCartStore.getState().load?.().catch(() => {});
      } else {
        setProblem({ kind: 'generic', message: 'We could not place your demo order just now. Nothing was charged. Please try again.' });
        toast.error('We could not place your demo order. Please try again.');
      }
    },
  });

  function onSubmit(values) {
    setProblem(null);
    // Only ids, quantities and choices are sent. Prices and totals are recomputed from the catalogue by the server.
    mutation.mutate({
      idempotencyKey,
      couponCode,
      // pricePaise is only compared with the server's price to spot a change the customer has not seen; it never sets a price.
      lines: lines.map((l) => ({ lineId: l.lineId, productId: l.productId, quantity: l.quantity, selection: l.selection, title: l.title, pricePaise: l.pricePaise })),
      contact: { fullName: values.fullName, email: values.email, phone: values.phone },
      address: { line1: values.line1, line2: values.line2, landmark: values.landmark, city: values.city, state: values.state, pin: values.pin },
      paymentMethod: values.paymentMethod,
    });
  }

  // After success the cart is emptied just before we navigate: show nothing rather than flashing the empty state.
  if (mutation.isSuccess) return null;

  if (lines.length === 0) {
    return (
      <>
        <PageMeta title="Checkout" noindex />
        <PageHeader title="Checkout" breadcrumbs={[{ label: 'Home', to: '/' }, { label: 'Cart', to: '/cart' }, { label: 'Checkout' }]} />
        <div className="container-page py-10">
          <EmptyState
            icon={ShoppingBag}
            title="Your cart is empty"
            description="Add something to your cart before checking out."
            action={<Button as={Link} to="/shop">Continue shopping</Button>}
          />
        </div>
      </>
    );
  }

  const totalForButton = formatINR(totals.totalPaise);

  return (
    <>
      <PageMeta title="Demo checkout" noindex />
      <PageHeader
        eyebrow="Demo checkout"
        title="Checkout"
        breadcrumbs={[{ label: 'Home', to: '/' }, { label: 'Cart', to: '/cart' }, { label: 'Checkout' }]}
      />

      <div className="container-page py-8">
        <DemoNotice title="This is a demo checkout">
          No payment is taken, nothing will be shipped, and no email or SMS is sent. Please <strong>do not enter real personal details</strong>:
          what you type stays in this browser only, so the confirmation page can show it.
        </DemoNotice>

        <div className="mt-8 grid gap-8 lg:grid-cols-[minmax(0,1fr)_24rem] lg:gap-12">
          <form onSubmit={handleSubmit(onSubmit)} noValidate className="min-w-0 space-y-6" aria-label="Demo checkout form">
            {problem && (
              <div role="alert" className="flex gap-3 rounded-lg border border-pink/40 bg-pink-50 p-4 text-small text-pink-600">
                <AlertTriangle className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
                <div>
                  <p className="font-semibold">{problem.kind === 'cart' ? 'Your cart changed' : 'We could not place your demo order'}</p>
                  <p>{problem.message}</p>
                  {problem.issues?.length > 0 && (
                    <ul className="mt-1 list-disc pl-5">
                      {problem.issues.map((i) => <li key={i.productId}>{i.title}: {i.problem}</li>)}
                    </ul>
                  )}
                  {problem.kind === 'cart' && <Link to="/cart" className="mt-2 inline-block font-medium underline underline-offset-4">Review your cart</Link>}
                </div>
              </div>
            )}

            <Step number={1} title="Contact information">
              <div className="grid gap-5 sm:grid-cols-2">
                <FormField label="Full name" required error={errors.fullName?.message} className="sm:col-span-2">
                  {(f) => <Input autoComplete="name" {...f} {...register('fullName')} />}
                </FormField>
                <FormField label="Email address" required error={errors.email?.message}>
                  {(f) => <Input type="email" autoComplete="email" {...f} {...register('email')} />}
                </FormField>
                <FormField label="Mobile number" required error={errors.phone?.message} hint="10-digit Indian mobile number">
                  {(f) => <Input type="tel" inputMode="numeric" autoComplete="tel-national" maxLength={10} {...f} {...register('phone')} />}
                </FormField>
              </div>
            </Step>

            <Step number={2} title="Delivery address">
              <div className="grid gap-5 sm:grid-cols-2">
                <FormField label="House number and street" required error={errors.line1?.message} className="sm:col-span-2">
                  {(f) => <Input autoComplete="address-line1" {...f} {...register('line1')} />}
                </FormField>
                <FormField label="Apartment, locality or area" error={errors.line2?.message}>
                  {(f) => <Input autoComplete="address-line2" {...f} {...register('line2')} />}
                </FormField>
                <FormField label="Landmark (optional)" error={errors.landmark?.message}>
                  {(f) => <Input {...f} {...register('landmark')} />}
                </FormField>
                <FormField label="City or town" required error={errors.city?.message}>
                  {(f) => <Input autoComplete="address-level2" {...f} {...register('city')} />}
                </FormField>
                <FormField label="State" required error={errors.state?.message}>
                  {(f) => (
                    <Select autoComplete="address-level1" {...f} {...register('state')}>
                      <option value="">Choose your state</option>
                      {indianStates.map((s) => <option key={s} value={s}>{s}</option>)}
                    </Select>
                  )}
                </FormField>
                <FormField label="PIN code" required error={errors.pin?.message} hint="6 digits">
                  {(f) => <Input inputMode="numeric" autoComplete="postal-code" maxLength={6} {...f} {...register('pin')} />}
                </FormField>
              </div>
            </Step>

            <Step number={3} title="Payment method">
              <fieldset aria-describedby="payment-note payment-error">
                <legend className="sr-only">Choose a payment method</legend>
                {config.isPending && <Skeleton className="h-40 w-full" />}
                {config.isError && (
                  <p role="alert" className="text-small text-pink-600">
                    Payment options could not be loaded. <button type="button" onClick={() => config.refetch()} className="font-medium underline underline-offset-4">Try again</button>
                  </p>
                )}
                <ul className="space-y-3">
                  {paymentMethods.map((m) => (
                    <li key={m.id} className="rounded-md border border-line p-3 has-[:checked]:border-pink has-[:checked]:bg-pink-50">
                      <Checkbox type="radio" value={m.id} label={<span className="font-medium">{m.label} <span className="ml-1 rounded-sm bg-gold-50 px-1.5 py-0.5 text-[11px] font-medium text-marigold-text">Demo</span></span>} description={m.note} {...register('paymentMethod')} />
                    </li>
                  ))}
                </ul>
                {errors.paymentMethod && <p id="payment-error" role="alert" className="mt-2 text-caption font-medium text-pink-600">{errors.paymentMethod.message}</p>}
              </fieldset>
              <p id="payment-note" className="mt-4 rounded-md bg-ivory p-3 text-caption text-brown-muted">
                This only records which method you would choose. <strong>No payment page opens and no card, UPI or bank details are asked for or stored.</strong>
              </p>
            </Step>

            <Step number={4} title="Review and place your demo order">
              <ul className="divide-y divide-line">
                {lines.map((l) => (
                  <li key={l.lineId} className="flex items-center gap-3 py-3 first:pt-0">
                    <LineThumb product={products.get(l.productId)} art={l.art} className="size-14" />
                    <div className="min-w-0 flex-1">
                      <p className="line-clamp-1 text-small font-medium text-brown">{l.title}</p>
                      <p className="text-caption text-brown-muted">{l.variantLabel ? `${l.variantLabel} · ` : ''}Qty {l.quantity}</p>
                    </div>
                    <p className="text-small font-medium text-brown">{formatINR(l.pricePaise * l.quantity)}</p>
                  </li>
                ))}
              </ul>
              <div className="mt-5 rounded-md border border-line p-3">
                <Checkbox
                  label="I understand this is a demo: no payment will be taken and nothing will be shipped."
                  aria-invalid={errors.consent ? true : undefined}
                  aria-describedby={errors.consent ? 'consent-error' : undefined}
                  {...register('consent')}
                />
                {errors.consent && <p id="consent-error" role="alert" className="mt-2 text-caption font-medium text-pink-600">{errors.consent.message}</p>}
              </div>
              <Button type="submit" size="lg" fullWidth className="mt-5" loading={mutation.isPending}>
                Place demo order ({totalForButton})
              </Button>
              <p className="mt-2 text-center text-caption text-brown-muted">
                {mutation.isPending ? 'Placing your demo order… please do not refresh.' : 'No money moves. This records a demo order in your browser.'}
              </p>
            </Step>
          </form>

          <aside aria-label="Order summary" className="space-y-4 self-start rounded-lg border border-line bg-white p-5 shadow-card lg:sticky lg:top-44">
            <div className="flex items-baseline justify-between">
              <h2 className="text-h3">Order summary</h2>
              <Link to="/cart" className="text-small font-medium text-pink underline underline-offset-4 hover:text-pink-600">Edit cart</Link>
            </div>
            <OrderSummary totals={totals} couponCode={totals.coupon.status === 'applied' ? totals.coupon.code : ''} />
          </aside>
        </div>
      </div>
    </>
  );
}
