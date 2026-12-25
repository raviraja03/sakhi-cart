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
import { useT } from '../../i18n/useT.js';

function OrderResult({ order }) {
  const t = useT();
  return (
    <div role="status" className="mt-6 rounded-lg border border-line bg-white p-5 shadow-card">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone="solid-brown" size="sm">{t('pages.track.demoOrder')}</Badge>
        <Badge tone="gold" size="sm">{t('pages.track.notCollected')}</Badge>
      </div>
      <p className="mt-3 text-h4">{order.number}</p>
      <p className="text-small text-brown-muted">{t('pages.track.recorded', { when: formatDateTime(order.placedAt) })} · {t('common.items', { count: order.totals.itemCount })} · {formatINR(order.totals.totalPaise)}</p>
      <p className="mt-3 rounded-md bg-gold-50 p-3 text-small text-brown">
        {t.rich('pages.track.status', { b: (s) => <strong>{s}</strong> })}
      </p>
      <Button as={Link} to={`/order-confirmation/${order.id}`} variant="secondary" className="mt-4">{t('pages.track.view')}</Button>
    </div>
  );
}

function TrackForm() {
  const t = useT();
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
      <DemoNotice title={t('pages.track.noticeTitle')} className="mb-8">
        {t.rich('pages.track.noticeBody', { b: (s) => <strong>{s}</strong> })}
      </DemoNotice>
      <div className="max-w-xl">
        <form onSubmit={handleSubmit(onSubmit)} noValidate aria-label={t('pages.track.formLabel')} className="rounded-lg border border-line bg-white p-5 shadow-card md:p-7">
          <FormField label={t('pages.track.number')} required error={errors.orderNumber?.message} hint={t('pages.track.numberHint')}>
            {(f) => <Input autoComplete="off" autoCapitalize="characters" {...f} {...register('orderNumber')} />}
          </FormField>
          <Button type="submit" size="lg" className="mt-5" leftIcon={PackageSearch}>{t('pages.track.find')}</Button>
        </form>

        {searched && found && <OrderResult order={found} />}
        {searched && !found && (
          <div role="status" className="mt-6 flex gap-3 rounded-lg border border-line bg-white p-5">
            <SearchX className="mt-0.5 size-5 shrink-0 text-brown-muted" aria-hidden="true" />
            <div className="text-small">
              <p className="font-medium text-brown">{t('pages.track.notFound', { number: searched })}</p>
              <p className="mt-1 text-brown-muted">{t.rich('pages.track.notFoundBody', { link: (s) => <Link to="/shop" className="text-pink underline underline-offset-4">{s}</Link> })}</p>
            </div>
          </div>
        )}

        {orders.length > 0 && (
          <section aria-labelledby="recent-orders" className="mt-8">
            <h2 id="recent-orders" className="text-h4">{t('pages.track.inBrowser')}</h2>
            <ul className="mt-3 divide-y divide-line rounded-lg border border-line bg-white">
              {orders.map((o) => (
                <li key={o.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-small">
                  <span><strong className="text-brown">{o.number}</strong> <span className="text-brown-muted">· {formatDateTime(o.placedAt)}</span></span>
                  <Link to={`/order-confirmation/${o.id}`} className="font-medium text-pink underline-offset-4 hover:underline coarse:-mx-2 coarse:inline-flex coarse:min-h-tap coarse:items-center coarse:px-2">{t('pages.track.viewShort')}</Link>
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
  const t = useT();
  return (
    <InfoPage noindex eyebrow={t('pages.track.eyebrow')} title={t('pages.track.title')} description={t('pages.track.description')}>
      {() => <TrackForm />}
    </InfoPage>
  );
}
