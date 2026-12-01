import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { PackageSearch, SearchX } from 'lucide-react';
import InfoPage from '../../components/info/InfoPage.jsx';
import DemoNotice from '../../components/layout/DemoNotice.jsx';
import Badge from '../../components/ui/Badge.jsx';
import Button from '../../components/ui/Button.jsx';
import FormField from '../../components/ui/FormField.jsx';
import Input from '../../components/ui/Input.jsx';
import { trackOrderSchema } from '../../features/enquiries/schemas.js';
import { useOrderStore } from '../../features/orders/orderStore.js';
import { formatDateTime, formatINR } from '../../lib/format.js';

function OrderResult({ order }) {
  return (
    <div role="status" className="mt-6 rounded-lg border border-line bg-white p-5 shadow-card">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone="solid-brown" size="sm">Demo order</Badge>
        <Badge tone="gold" size="sm">Payment not collected</Badge>
      </div>
      <p className="mt-3 text-h4">{order.number}</p>
      <p className="text-small text-brown-muted">Recorded {formatDateTime(order.placedAt)} · {order.totals.itemCount} {order.totals.itemCount === 1 ? 'item' : 'items'} · {formatINR(order.totals.totalPaise)}</p>
      <p className="mt-3 rounded-md bg-gold-50 p-3 text-small text-brown">
        <strong>Status: demo order recorded.</strong> This was a demonstration, so nothing was packed, shipped or delivered and there is no courier tracking.
      </p>
      <Button as={Link} to={`/order-confirmation/${order.id}`} variant="secondary" className="mt-4">View demo order</Button>
    </div>
  );
}

function TrackForm() {
  const orders = useOrderStore((s) => s.orders);
  const [searched, setSearched] = useState(null);
  const { register, handleSubmit, formState: { errors } } = useForm({
    resolver: zodResolver(trackOrderSchema), defaultValues: { orderNumber: '' }, mode: 'onTouched',
  });

  const onSubmit = ({ orderNumber }) => setSearched(orderNumber.trim().toUpperCase());
  // Look the order up at render time, so clearing demo data elsewhere is reflected straight away.
  const found = searched ? orders.find((o) => o.number === searched) : null;

  return (
    <div className="container-page py-10">
      <DemoNotice title="Demo order lookup" className="mb-8">
        This page looks up demo orders recorded <strong>in this browser only</strong>. The live marketplace will show real courier tracking once shipping partners are confirmed.
      </DemoNotice>
      <div className="max-w-xl">
        <form onSubmit={handleSubmit(onSubmit)} noValidate aria-label="Track a demo order" className="rounded-lg border border-line bg-white p-5 shadow-card md:p-7">
          <FormField label="Demo order number" required error={errors.orderNumber?.message} hint="From your demo order confirmation, for example DEMO-ABC12XYZ">
            {(f) => <Input autoComplete="off" autoCapitalize="characters" {...f} {...register('orderNumber')} />}
          </FormField>
          <Button type="submit" size="lg" className="mt-5" leftIcon={PackageSearch}>Find demo order</Button>
        </form>

        {searched && found && <OrderResult order={found} />}
        {searched && !found && (
          <div role="status" className="mt-6 flex gap-3 rounded-lg border border-line bg-white p-5">
            <SearchX className="mt-0.5 size-5 shrink-0 text-brown-muted" aria-hidden="true" />
            <div className="text-small">
              <p className="font-medium text-brown">No demo order {searched} in this browser</p>
              <p className="mt-1 text-brown-muted">Demo orders are kept only on the device that placed them, and only the last five. Check the number, or <Link to="/shop" className="text-pink underline underline-offset-4">place a demo order</Link>.</p>
            </div>
          </div>
        )}

        {orders.length > 0 && (
          <section aria-labelledby="recent-orders" className="mt-8">
            <h2 id="recent-orders" className="text-h4">Demo orders in this browser</h2>
            <ul className="mt-3 divide-y divide-line rounded-lg border border-line bg-white">
              {orders.map((o) => (
                <li key={o.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-small">
                  <span><strong className="text-brown">{o.number}</strong> <span className="text-brown-muted">· {formatDateTime(o.placedAt)}</span></span>
                  <Link to={`/order-confirmation/${o.id}`} className="font-medium text-pink underline-offset-4 hover:underline">View</Link>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </div>
  );
}

export default function TrackOrderPage() {
  return (
    <InfoPage noindex eyebrow="Support" title="Track Your Order" description="Look up a demo order recorded in this browser.">
      {() => <TrackForm />}
    </InfoPage>
  );
}
