import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, ExternalLink, MapPin, Phone } from 'lucide-react';
import Button from '../../components/ui/Button.jsx';
import Checkbox from '../../components/ui/Checkbox.jsx';
import ErrorState from '../../components/ui/ErrorState.jsx';
import FormField from '../../components/ui/FormField.jsx';
import Input from '../../components/ui/Input.jsx';
import Modal from '../../components/ui/Modal.jsx';
import Select from '../../components/ui/Select.jsx';
import { Skeleton } from '../../components/ui/Skeleton.jsx';
import Textarea from '../../components/ui/Textarea.jsx';
import { useToast } from '../../components/ui/toast/useToast.js';
import { errorText } from '../../features/auth/helpers.js';
import { fieldErrorsOf } from '../../features/catalogue/helpers.js';
import { SellerPage, StatusTag } from '../../features/catalogue/PortalShell.jsx';
import {
  CANCEL_REASONS, COURIERS, ORDER_STATUS, RETURN_REASONS, RETURN_STATUS, SHIPMENT_STATUS, SHIPMENT_UPDATES,
} from '../../features/seller/portalLabels.js';
import { orderActions, useOrderAction, useSellerOrder } from '../../features/seller/portalApi.js';
import { formatDateTime, formatINR } from '../../lib/format.js';

const card = 'rounded-lg border border-line bg-white p-5 shadow-card';
const clean = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== '' && v !== undefined && v !== null));

function DispatchDialog({ order, onClose }) {
  const toast = useToast();
  const [form, setForm] = useState({ courier: COURIERS[0], other: '', trackingNumber: '', trackingUrl: '', note: '' });
  const dispatch = useOrderAction(order.id, (body) => orderActions(order.id).dispatch(body));
  const errors = fieldErrorsOf(dispatch.error);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  return (
    <Modal open onClose={onClose} title="Hand over to the courier" size="sm">
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          const carrier = form.courier === 'OTHER' ? form.other.trim() : form.courier;
          dispatch.mutate(clean({ carrier, trackingNumber: form.trackingNumber.trim(), trackingUrl: form.trackingUrl.trim(), note: form.note.trim() }), {
            onSuccess: () => { toast.success('Marked as dispatched. The customer can now follow the parcel.'); onClose(); },
          });
        }}
      >
        <p className="text-small text-brown-muted">Fill this in after the courier has collected the parcel, or after you drop it at the courier office.</p>
        <FormField label="Courier" required error={errors.carrier}>
          {(f) => <Select value={form.courier} onChange={set('courier')} {...f}>{COURIERS.map((c) => <option key={c} value={c}>{c}</option>)}<option value="OTHER">Another courier</option></Select>}
        </FormField>
        {form.courier === 'OTHER' && <FormField label="Courier name" required>{(f) => <Input value={form.other} onChange={set('other')} maxLength={60} required {...f} />}</FormField>}
        <FormField label="Tracking number" hint="Printed on the courier receipt (AWB or consignment number)" error={errors.trackingNumber}>
          {(f) => <Input value={form.trackingNumber} onChange={set('trackingNumber')} maxLength={60} autoComplete="off" {...f} />}
        </FormField>
        <FormField label="Tracking link" hint="Optional. Must start with https://" error={errors.trackingUrl}>
          {(f) => <Input type="url" inputMode="url" value={form.trackingUrl} onChange={set('trackingUrl')} placeholder="https://" maxLength={500} {...f} />}
        </FormField>
        <FormField label="Note" hint="Optional" error={errors.note}>{(f) => <Input value={form.note} onChange={set('note')} maxLength={300} {...f} />}</FormField>
        {dispatch.error && !Object.keys(errors).length && <p role="alert" className="text-small text-pink-600">{errorText(dispatch.error)}</p>}
        <div className="flex justify-end gap-2"><Button variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" loading={dispatch.isPending}>Mark as dispatched</Button></div>
      </form>
    </Modal>
  );
}

function ShipmentUpdateDialog({ order, shipment, onClose }) {
  const toast = useToast();
  const [form, setForm] = useState({ status: '', location: '', note: '', trackingNumber: shipment.trackingNumber ?? '', trackingUrl: shipment.trackingUrl ?? '' });
  const update = useOrderAction(order.id, (body) => orderActions(order.id).updateShipment(shipment.id, body));
  const errors = fieldErrorsOf(update.error);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  return (
    <Modal open onClose={onClose} title="Update delivery" size="sm">
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          const body = clean({
            status: form.status, location: form.location.trim(), note: form.note.trim(),
            ...(form.trackingNumber.trim() !== (shipment.trackingNumber ?? '') && { trackingNumber: form.trackingNumber.trim() }),
            ...(form.trackingUrl.trim() !== (shipment.trackingUrl ?? '') && { trackingUrl: form.trackingUrl.trim() }),
          });
          update.mutate(body, { onSuccess: () => { toast.success('Delivery updated.'); onClose(); } });
        }}
      >
        <FormField label="Where is the parcel now?" error={errors.status}>
          {(f) => (
            <Select value={form.status} onChange={set('status')} {...f}>
              <option value="">No change ({SHIPMENT_STATUS[shipment.status]?.label ?? shipment.status})</option>
              {SHIPMENT_UPDATES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </Select>
          )}
        </FormField>
        {form.status === 'DELIVERED' && <p className="rounded-md bg-gold-50 p-3 text-small">Choose this only when the customer has received the parcel. Your earnings for this order are counted from delivery.</p>}
        <FormField label="Place" hint="Optional, e.g. Jaipur hub" error={errors.location}>{(f) => <Input value={form.location} onChange={set('location')} maxLength={100} {...f} />}</FormField>
        <FormField label="Note" hint="Optional" error={errors.note}>{(f) => <Input value={form.note} onChange={set('note')} maxLength={300} {...f} />}</FormField>
        <details className="rounded-md border border-line p-3">
          <summary className="cursor-pointer text-small font-medium">Correct the tracking details</summary>
          <div className="mt-3 space-y-3">
            <FormField label="Tracking number" error={errors.trackingNumber}>{(f) => <Input value={form.trackingNumber} onChange={set('trackingNumber')} maxLength={60} {...f} />}</FormField>
            <FormField label="Tracking link" hint="Must start with https://" error={errors.trackingUrl}>{(f) => <Input type="url" value={form.trackingUrl} onChange={set('trackingUrl')} maxLength={500} {...f} />}</FormField>
          </div>
        </details>
        {update.error && !Object.keys(errors).length && <p role="alert" className="text-small text-pink-600">{errorText(update.error)}</p>}
        <div className="flex justify-end gap-2"><Button variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" loading={update.isPending}>Save</Button></div>
      </form>
    </Modal>
  );
}

function CancelDialog({ order, onClose }) {
  const toast = useToast();
  const active = order.items.filter((i) => i.status === 'ACTIVE');
  const [reason, setReason] = useState('OUT_OF_STOCK');
  const [note, setNote] = useState('');
  const [restock, setRestock] = useState(false);
  const [chosen, setChosen] = useState(() => active.map((i) => i.id));
  const cancel = useOrderAction(order.id, (body) => orderActions(order.id).cancel(body));
  const errors = fieldErrorsOf(cancel.error);
  const value = active.filter((i) => chosen.includes(i.id)).reduce((n, i) => n + i.lineTotalMinor, 0);
  return (
    <Modal open onClose={onClose} title="Cancel items" size="sm">
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          cancel.mutate(
            clean({ reason, note: note.trim(), restock, ...(chosen.length < active.length && { itemIds: chosen }) }),
            { onSuccess: () => { toast.success('Cancelled. The customer is being refunded.'); onClose(); } },
          );
        }}
      >
        <p className="rounded-md bg-gold-50 p-3 text-small">The customer gets their money back for these items automatically, and sees your reason. Cancel only when you really cannot send them.</p>
        {active.length > 1 && (
          <fieldset className="space-y-2">
            <legend className="text-small font-medium">Which items?</legend>
            {active.map((i) => (
              <Checkbox key={i.id} label={`${i.title}${i.variant ? ` (${i.variant})` : ''} × ${i.quantity}`} checked={chosen.includes(i.id)}
                onChange={(e) => setChosen((c) => (e.target.checked ? [...c, i.id] : c.filter((x) => x !== i.id)))} />
            ))}
          </fieldset>
        )}
        <FormField label="Reason" required>{(f) => <Select value={reason} onChange={(e) => setReason(e.target.value)} {...f}>{CANCEL_REASONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select>}</FormField>
        <FormField label="Message for the customer" required={reason === 'OTHER'} hint={reason === 'OTHER' ? 'At least 5 characters' : 'Optional'} error={errors.note}>
          {(f) => <Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} {...f} />}
        </FormField>
        <Checkbox label="Put these items back in stock" description="Only if you still have them and can sell them again." checked={restock} onChange={(e) => setRestock(e.target.checked)} />
        <p className="text-small">Refund to the customer: <strong>{formatINR(value)}</strong>{chosen.length === active.length ? ' (plus any shipping they paid, if nothing else is left in their order)' : ''}</p>
        {cancel.error && !Object.keys(errors).length && <p role="alert" className="text-small text-pink-600">{errorText(cancel.error)}</p>}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>Keep the order</Button>
          <Button type="submit" loading={cancel.isPending} disabled={!chosen.length}>Cancel {chosen.length === active.length ? 'all' : chosen.length} {chosen.length === 1 ? 'item' : 'items'}</Button>
        </div>
      </form>
    </Modal>
  );
}

function NextStep({ order, onDialog }) {
  const toast = useToast();
  const accept = useOrderAction(order.id, () => orderActions(order.id).accept());
  const pack = useOrderAction(order.id, () => orderActions(order.id).pack());
  const busy = accept.isPending || pack.isPending;
  const error = accept.error ?? pack.error;
  const { actions } = order;
  const openShipment = order.shipments.find((s) => !['DELIVERED', 'RTO_DELIVERED', 'CANCELLED'].includes(s.status));
  const meta = ORDER_STATUS[order.status];
  return (
    <section aria-labelledby="next-step" className={`${card} space-y-4`}>
      <div className="flex flex-wrap items-center gap-3">
        <h2 id="next-step" className="text-h4">Next step</h2>
        <StatusTag meta={meta} fallback={order.status} />
      </div>
      <p className="text-brown">{meta?.text}</p>
      <div className="flex flex-wrap gap-3">
        {actions.accept && <Button loading={accept.isPending} disabled={busy} onClick={() => accept.mutate(undefined, { onSuccess: () => toast.success('Order confirmed. Start preparing it.') })}>Confirm order</Button>}
        {actions.pack && <Button loading={pack.isPending} disabled={busy} onClick={() => pack.mutate(undefined, { onSuccess: () => toast.success('Marked ready to ship.') })}>Mark ready to ship</Button>}
        {actions.dispatch && <Button variant={actions.pack ? 'neutral' : 'primary'} disabled={busy} onClick={() => onDialog('dispatch')}>{actions.pack ? 'Already sent? Add courier details' : 'Hand over to courier'}</Button>}
        {actions.updateShipment && openShipment && <Button onClick={() => onDialog({ shipment: openShipment })}>Update delivery</Button>}
        {actions.cancel && <Button variant="ghost" disabled={busy} onClick={() => onDialog('cancel')}>Cannot send it? Cancel items</Button>}
      </div>
      {error && <p role="alert" className="text-small text-pink-600">{errorText(error)}</p>}
    </section>
  );
}

function Order() {
  const { id } = useParams();
  const query = useSellerOrder(id);
  const [dialog, setDialog] = useState(null);
  if (query.isPending) return <Skeleton className="h-96 rounded-lg" />;
  if (query.isError) return <ErrorState title="We could not load this order" description={errorText(query.error)} onRetry={() => query.refetch()} />;
  const order = query.data;
  return (
    <div className="space-y-6">
      <Link to="/seller/orders" className="inline-flex items-center gap-1 text-small text-pink underline underline-offset-4"><ArrowLeft className="size-4" aria-hidden="true" />All orders</Link>
      <div>
        <h2 className="text-h3">Order {order.orderNumber}</h2>
        <p className="text-small text-brown-muted">Placed {formatDateTime(order.placedAt)}</p>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="space-y-6">
          <NextStep order={order} onDialog={setDialog} />
          {order.status === 'CANCELLED' && order.cancellationReason && (
            <p className={`${card} text-small`}>Cancelled {order.cancelledBy === 'SELLER' ? 'by you' : order.cancelledBy === 'CUSTOMER' ? 'by the customer' : ''}{order.cancelledAt ? ` on ${formatDateTime(order.cancelledAt)}` : ''}: {order.cancellationReason}</p>
          )}

          <section aria-labelledby="items" className={card}>
            <h2 id="items" className="text-h4">Items to send</h2>
            <ul className="mt-3 divide-y divide-line">
              {order.items.map((i) => (
                <li key={i.id} className="flex gap-4 py-3">
                  {i.imageUrl ? <img src={i.imageUrl} alt="" className="size-16 shrink-0 rounded object-cover" /> : <span className="size-16 shrink-0 rounded bg-brown-50" aria-hidden="true" />}
                  <div className="min-w-0 flex-1">
                    <p className={i.status === 'CANCELLED' ? 'text-brown-muted line-through' : 'font-medium'}>{i.title}</p>
                    <p className="text-caption text-brown-muted">{[i.variant, `SKU ${i.sku}`].filter(Boolean).join(' · ')}</p>
                    {i.status !== 'ACTIVE' && <p className="text-caption font-medium text-pink-600">{i.status === 'CANCELLED' ? 'Cancelled' : 'Returned'}</p>}
                  </div>
                  <div className="text-right text-small">
                    <p className="text-h4 tabular-nums">× {i.quantity}</p>
                    <p className="text-brown-muted tabular-nums">{formatINR(i.lineTotalMinor)}</p>
                  </div>
                </li>
              ))}
            </ul>
            <dl className="mt-3 space-y-1 border-t border-line pt-3 text-small">
              <div className="flex justify-between"><dt>Items</dt><dd className="tabular-nums">{formatINR(order.subtotalMinor)}</dd></div>
              {order.discountMinor > 0 && <div className="flex justify-between"><dt>Discount</dt><dd className="tabular-nums">−{formatINR(order.discountMinor)}</dd></div>}
              {order.shippingMinor > 0 && <div className="flex justify-between"><dt>Shipping paid by the customer</dt><dd className="tabular-nums">{formatINR(order.shippingMinor)}</dd></div>}
              <div className="flex justify-between font-medium"><dt>Your part of the order</dt><dd className="tabular-nums">{formatINR(order.totalMinor)}</dd></div>
            </dl>
            {order.customerNote && <p className="mt-3 rounded-md bg-brown-50 p-3 text-small"><strong>Note from the customer:</strong> {order.customerNote}</p>}
          </section>

          {order.shipments.length > 0 && (
            <section aria-labelledby="shipping" className={card}>
              <h2 id="shipping" className="text-h4">Shipping</h2>
              {order.shipments.map((s) => (
                <div key={s.id} className="mt-3 space-y-3">
                  <div className="flex flex-wrap items-center gap-3">
                    <StatusTag meta={SHIPMENT_STATUS[s.status]} fallback={s.status} />
                    <span className="text-small">{s.carrier}{s.trackingNumber ? ` · ${s.trackingNumber}` : ''}</span>
                    {s.trackingUrl && <a href={s.trackingUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-small text-pink underline underline-offset-4">Track<ExternalLink className="size-3.5" aria-hidden="true" /><span className="sr-only"> (opens in a new tab)</span></a>}
                  </div>
                  <ol className="space-y-2 border-l-2 border-line pl-4 text-small">
                    {s.events.map((e, n) => (
                      <li key={n}><span className="font-medium">{SHIPMENT_STATUS[e.status]?.label ?? e.status}</span>{e.location ? `, ${e.location}` : ''}{e.description ? ` · ${e.description}` : ''}<span className="block text-caption text-brown-muted">{formatDateTime(e.occurredAt)}</span></li>
                    ))}
                  </ol>
                </div>
              ))}
            </section>
          )}

          {order.returns.length > 0 && (
            <section aria-labelledby="returns" className={card}>
              <h2 id="returns" className="text-h4">Return requests</h2>
              <ul className="mt-3 space-y-2 text-small">
                {order.returns.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-center gap-3">
                    <Link to={`/seller/returns?q=${r.returnNumber}`} className="text-pink underline underline-offset-4">{r.returnNumber}</Link>
                    <span>{r.quantity} × {order.items.find((i) => i.id === r.orderItemId)?.title} · {RETURN_REASONS[r.reasonCode]}</span>
                    <StatusTag meta={RETURN_STATUS[r.status]} fallback={r.status} size="sm" />
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>

        <aside className="space-y-6">
          <section aria-labelledby="ship-to" className={card}>
            <h2 id="ship-to" className="text-h4">Deliver to</h2>
            {order.shipTo ? (
              <>
                <address className="mt-3 space-y-1 text-small not-italic">
                  <p className="font-medium">{order.shipTo.fullName}</p>
                  <p className="flex gap-2"><MapPin className="mt-0.5 size-4 shrink-0" aria-hidden="true" /><span>{[order.shipTo.line1, order.shipTo.line2, order.shipTo.landmark].filter(Boolean).join(', ')}<br />{order.shipTo.city}, {order.shipTo.state} {order.shipTo.pincode}</span></p>
                  <p className="flex gap-2"><Phone className="size-4 shrink-0" aria-hidden="true" /><a href={`tel:${order.shipTo.phone}`} className="text-pink underline underline-offset-4">{order.shipTo.phone}</a></p>
                </address>
                <p className="mt-3 text-caption text-brown-muted">Use these details only to deliver this order. Please do not share them or contact the customer for anything else.</p>
              </>
            ) : <p className="mt-3 text-small text-brown-muted">Not shown for cancelled orders.</p>}
          </section>
          <section aria-labelledby="history" className={card}>
            <h2 id="history" className="text-h4">History</h2>
            <ol className="mt-3 space-y-2 text-small">
              {order.timeline.length === 0 && <li className="text-brown-muted">Nothing has happened yet.</li>}
              {order.timeline.map((t, n) => (
                <li key={n}><span className="font-medium">{ORDER_STATUS[t.to]?.label ?? t.to}</span>{t.note ? ` · ${t.note}` : ''}<span className="block text-caption text-brown-muted">{formatDateTime(t.at)}</span></li>
              ))}
            </ol>
          </section>
        </aside>
      </div>

      {dialog === 'dispatch' && <DispatchDialog order={order} onClose={() => setDialog(null)} />}
      {dialog === 'cancel' && <CancelDialog order={order} onClose={() => setDialog(null)} />}
      {dialog?.shipment && <ShipmentUpdateDialog order={order} shipment={dialog.shipment} onClose={() => setDialog(null)} />}
    </div>
  );
}

export default function SellerOrderPage() {
  return (
    <SellerPage title="Order details" description="Everything you need to prepare and send this order." permission="seller_orders.manage">
      <Order />
    </SellerPage>
  );
}
