import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Truck } from 'lucide-react';
import { useCan } from '../../auth/authStore.js';
import { Button, Checkbox, Field, Input, Select, Textarea } from '../../components/ui/controls.jsx';
import { DetailList, PageHeader, Section } from '../../components/ui/data.jsx';
import { ConfirmDialog, ErrorState, Modal, Skeleton } from '../../components/ui/feedback.jsx';
import StatusBadge from '../../components/ui/StatusBadge.jsx';
import { useAction, useAdminGet } from '../../hooks/useList.js';
import { errorText, fieldErrors, request } from '../../lib/api.js';
import { formatDateTime, money, toPaise } from '../../lib/format.js';
import { ORDER_STATUSES, PAYMENT_STATUSES, RETURN_REASONS, SHIPMENT_STATUSES, text } from './labels.js';
import RefundActions from './RefundActions.jsx';

const keys = (id) => [['order', id], 'orders', 'returns', 'refunds', 'dashboard'];

function FormModal({ title, onClose, onSubmit, loading, children, submitLabel }) {
  return (
    <Modal open onClose={onClose} title={title}
      footer={<div className="flex justify-end gap-2"><Button variant="ghost" onClick={onClose}>Cancel</Button><Button onClick={onSubmit} loading={loading}>{submitLabel}</Button></div>}>
      <form className="space-y-4" onSubmit={onSubmit} noValidate>{children}</form>
    </Modal>
  );
}

const shipmentSchema = z.object({ carrier: z.string().trim().min(2, 'Enter the courier.').max(60), trackingNumber: z.string().trim().max(60), trackingUrl: z.union([z.literal(''), z.url('Enter a full web address.')]) });
function NewShipment({ orderId, sellerOrder, onClose }) {
  const { register, handleSubmit, formState: { errors } } = useForm({ resolver: zodResolver(shipmentSchema), defaultValues: { carrier: '', trackingNumber: '', trackingUrl: '' } });
  const save = useAction((b) => request(`/admin/orders/${orderId}/seller-orders/${sellerOrder.id}/shipments`, { method: 'POST', body: b }), { success: 'Shipment created.', invalidate: keys(orderId), onSuccess: onClose });
  const server = fieldErrors(save.error);
  const submit = handleSubmit((v) => save.mutate({ carrier: v.carrier, ...(v.trackingNumber && { trackingNumber: v.trackingNumber }), ...(v.trackingUrl && { trackingUrl: v.trackingUrl }) }));
  return (
    <FormModal title={`Ship ${sellerOrder.sellerName}'s items`} onClose={onClose} onSubmit={submit} loading={save.isPending} submitLabel="Create shipment">
      <Field label="Courier" required error={errors.carrier?.message ?? server.carrier}>{(f) => <Input placeholder="India Post, Delhivery…" {...register('carrier')} {...f} />}</Field>
      <Field label="Tracking number" error={errors.trackingNumber?.message ?? server.trackingNumber} hint="Optional until the label is made">{(f) => <Input {...register('trackingNumber')} {...f} />}</Field>
      <Field label="Tracking link" error={errors.trackingUrl?.message ?? server.trackingUrl}>{(f) => <Input type="url" {...register('trackingUrl')} {...f} />}</Field>
    </FormModal>
  );
}

function UpdateShipment({ orderId, shipment, onClose }) {
  const [status, setStatus] = useState('IN_TRANSIT');
  const [location, setLocation] = useState('');
  const [description, setDescription] = useState('');
  const [tracking, setTracking] = useState(shipment.trackingNumber ?? '');
  const save = useAction(() => request(`/admin/shipments/${shipment.id}`, { method: 'PATCH', body: { status, ...(location && { location }), ...(description && { description }), ...(tracking && tracking !== shipment.trackingNumber && { trackingNumber: tracking }) } }), {
    success: 'Shipment updated.', invalidate: keys(orderId), onSuccess: onClose,
  });
  return (
    <FormModal title="Update shipment" onClose={onClose} onSubmit={(e) => { e?.preventDefault?.(); save.mutate(); }} loading={save.isPending} submitLabel="Save update">
      <p className="text-small text-brown-muted">No courier is connected yet, so tracking is updated by hand. Delivery updates the order automatically.</p>
      <Field label="New status">{(f) => <Select value={status} onChange={(e) => setStatus(e.target.value)} {...f}>{SHIPMENT_STATUSES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select>}</Field>
      <Field label="Tracking number">{(f) => <Input value={tracking} onChange={(e) => setTracking(e.target.value)} {...f} />}</Field>
      <Field label="Location">{(f) => <Input value={location} onChange={(e) => setLocation(e.target.value)} {...f} />}</Field>
      <Field label="Note">{(f) => <Input value={description} onChange={(e) => setDescription(e.target.value)} {...f} />}</Field>
      {save.error && <p role="alert" className="text-small text-pink-600">{errorText(save.error)}</p>}
    </FormModal>
  );
}

const returnSchema = z.object({ orderItemId: z.string().min(1, 'Choose the item.'), quantity: z.coerce.number().int().min(1, 'At least 1.'), reasonCode: z.string().min(1), reasonText: z.string().trim().max(1000) });
function NewReturn({ order, onClose }) {
  const items = order.sellerOrders.flatMap((so) => so.items.filter((i) => i.status === 'ACTIVE'));
  const { register, handleSubmit, formState: { errors } } = useForm({ resolver: zodResolver(returnSchema), defaultValues: { orderItemId: items[0]?.id ?? '', quantity: 1, reasonCode: 'DAMAGED', reasonText: '' } });
  const save = useAction((b) => request(`/admin/orders/${order.id}/returns`, { method: 'POST', body: b }), { success: 'Return opened.', invalidate: keys(order.id), onSuccess: onClose });
  const server = fieldErrors(save.error);
  const submit = handleSubmit((v) => save.mutate({ orderItemId: v.orderItemId, quantity: v.quantity, reasonCode: v.reasonCode, ...(v.reasonText && { reasonText: v.reasonText }) }));
  return (
    <FormModal title="Open a return for the customer" onClose={onClose} onSubmit={submit} loading={save.isPending} submitLabel="Open return">
      <Field label="Item" error={errors.orderItemId?.message ?? server.orderItemId}>{(f) => <Select {...register('orderItemId')} {...f}>{items.map((i) => <option key={i.id} value={i.id}>{i.quantity} × {i.title} ({i.sku})</option>)}</Select>}</Field>
      <Field label="Quantity" error={errors.quantity?.message ?? server.quantity}>{(f) => <Input type="number" min="1" {...register('quantity')} {...f} />}</Field>
      <Field label="Reason">{(f) => <Select {...register('reasonCode')} {...f}>{RETURN_REASONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select>}</Field>
      <Field label="Customer's words" error={errors.reasonText?.message}>{(f) => <Textarea rows={3} {...register('reasonText')} {...f} />}</Field>
      {save.error && !Object.keys(server).length && <p role="alert" className="text-small text-pink-600">{errorText(save.error)}</p>}
    </FormModal>
  );
}

function NewRefund({ order, onClose }) {
  const max = order.refundableMinor / 100;
  const schema = z.object({ amount: z.string().refine((v) => { const p = toPaise(v); return p !== null && p > 0 && p <= order.refundableMinor; }, `Enter an amount up to ₹${max}.`), reason: z.string().trim().min(5, 'At least 5 characters.') });
  const { register, handleSubmit, formState: { errors } } = useForm({ resolver: zodResolver(schema), defaultValues: { amount: String(max), reason: '' } });
  const save = useAction((b) => request(`/admin/orders/${order.id}/refunds`, { method: 'POST', body: b }), { success: 'Refund requested. Finance approves and pays it.', invalidate: keys(order.id), onSuccess: onClose });
  const server = fieldErrors(save.error);
  const submit = handleSubmit((v) => save.mutate({ amountMinor: toPaise(v.amount), reason: v.reason }));
  return (
    <FormModal title="Request a refund" onClose={onClose} onSubmit={submit} loading={save.isPending} submitLabel="Request refund">
      <p className="text-small text-brown-muted">{money(order.refundableMinor)} of {money(order.capturedMinor)} paid can still be refunded. A different person must approve it.</p>
      <Field label="Amount (₹)" required error={errors.amount?.message ?? server.amountMinor}>{(f) => <Input inputMode="decimal" {...register('amount')} {...f} />}</Field>
      <Field label="Reason" required error={errors.reason?.message ?? server.reason}>{(f) => <Textarea rows={3} {...register('reason')} {...f} />}</Field>
    </FormModal>
  );
}

function ReturnRow({ order, ret, item, canManage }) {
  const [dialog, setDialog] = useState(null);
  const [restock, setRestock] = useState(true);
  const act = useAction(({ action, body }) => request(`/admin/returns/${ret.id}/${action}`, { method: 'POST', body: body ?? {} }), {
    success: (_r, { action }) => ({ approve: 'Return approved.', reject: 'Return rejected.', receive: 'Return received.', close: 'Return closed.', refund: 'Refund requested for this return.' }[action]),
    invalidate: keys(order.id), onSuccess: () => setDialog(null),
  });
  return (
    <li className="rounded-md border border-line p-3 text-small">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span><strong className="text-brown">{ret.returnNumber}</strong> · {ret.quantity} × {item?.title} · {text(RETURN_REASONS, ret.reasonCode)}</span>
        <StatusBadge status={ret.status} />
      </div>
      {ret.reasonText && <p className="mt-1 text-brown-muted">“{ret.reasonText}”</p>}
      {ret.decisionNote && <p className="mt-1">Note: {ret.decisionNote}</p>}
      {canManage && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {ret.status === 'REQUESTED' && <Button size="sm" variant="green" onClick={() => act.mutate({ action: 'approve' })}>Approve</Button>}
          {['REQUESTED', 'APPROVED'].includes(ret.status) && <Button size="sm" variant="ghost" onClick={() => setDialog('reject')}>Reject</Button>}
          {ret.status === 'APPROVED' && <Button size="sm" onClick={() => setDialog('receive')}>Item received</Button>}
          {['APPROVED', 'RECEIVED'].includes(ret.status) && !ret.refundId && order.refundableMinor > 0 && <Button size="sm" variant="secondary" onClick={() => act.mutate({ action: 'refund' })}>Request refund</Button>}
          {['APPROVED', 'RECEIVED'].includes(ret.status) && <Button size="sm" variant="ghost" onClick={() => setDialog('close')}>Close without refund</Button>}
        </div>
      )}
      <Modal open={dialog === 'receive'} onClose={() => setDialog(null)} size="sm" title="Item received"
        footer={<div className="flex justify-end gap-2"><Button variant="ghost" onClick={() => setDialog(null)}>Cancel</Button><Button loading={act.isPending} onClick={() => act.mutate({ action: 'receive', body: { restock } })}>Confirm</Button></div>}>
        <Checkbox label="Put it back in stock" description="Only if it is undamaged and can be sold again." checked={restock} onChange={(e) => setRestock(e.target.checked)} />
      </Modal>
      <ConfirmDialog open={dialog === 'reject' || dialog === 'close'} title={dialog === 'reject' ? 'Reject this return?' : 'Close without a refund?'}
        reasonLabel={dialog === 'reject' ? 'Reason (shown to the customer)' : 'Resolution (e.g. replacement sent)'} minReason={dialog === 'reject' ? 5 : 0}
        confirmLabel={dialog === 'reject' ? 'Reject return' : 'Close return'} tone={dialog === 'reject' ? 'danger' : 'primary'} loading={act.isPending}
        onConfirm={(note) => act.mutate({ action: dialog, body: note ? { note } : {} })} onCancel={() => setDialog(null)} />
    </li>
  );
}

export default function OrderDetailPage() {
  const { id } = useParams();
  const can = useCan();
  const query = useAdminGet(['order', id], `/admin/orders/${id}`);
  const [dialog, setDialog] = useState(null);
  const cancel = useAction((reason) => request(`/admin/orders/${id}/cancel`, { method: 'POST', body: { reason } }), {
    success: (r) => (r.refundRequestedMinor ? `Order cancelled. A refund of ${money(r.refundRequestedMinor)} is waiting for finance.` : 'Order cancelled.'),
    invalidate: keys(id), onSuccess: () => setDialog(null),
  });

  if (query.isPending) return <Skeleton className="h-64 rounded-lg" />;
  if (query.isError) return <ErrorState title="We could not load this order" description={errorText(query.error)} onRetry={() => query.refetch()} />;
  const o = query.data;
  const items = new Map(o.sellerOrders.flatMap((so) => so.items).map((i) => [i.id, i]));
  const shippable = !['CANCELLED', 'PENDING_PAYMENT'].includes(o.status);
  const returnable = ['SHIPPED', 'PARTIALLY_SHIPPED', 'PARTIALLY_DELIVERED', 'DELIVERED', 'COMPLETED'].includes(o.status);

  return (
    <>
      <p className="mb-3 text-small"><Link to="/orders" className="text-pink underline underline-offset-4">← Orders</Link></p>
      <PageHeader title={`Order ${o.orderNumber}`} description={`Placed ${formatDateTime(o.placedAt)}`}
        actions={<>
          {returnable && can('orders.manage') && <Button variant="neutral" onClick={() => setDialog('return')}>Open a return</Button>}
          {o.refundableMinor > 0 && can('orders.manage') && <Button variant="neutral" onClick={() => setDialog('refund')}>Request refund</Button>}
          {o.canCancel && can('orders.cancel') && <Button variant="danger" onClick={() => setDialog('cancel')}>Cancel order</Button>}
        </>}>
        <div className="mt-2 flex flex-wrap gap-2"><StatusBadge status={o.status} text={text(ORDER_STATUSES, o.status)} /><StatusBadge status={o.paymentStatus} text={text(PAYMENT_STATUSES, o.paymentStatus)} /></div>
      </PageHeader>
      {o.cancellationReason && <p className="mb-4 rounded-md bg-pink-50 p-3 text-small text-pink-600">Cancelled {formatDateTime(o.cancelledAt)}: {o.cancellationReason}</p>}

      <div className="grid gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="space-y-5">
          {o.sellerOrders.map((so) => (
            <Section key={so.id} title={<>{so.sellerName} <StatusBadge status={so.status} /></>}
              actions={shippable && so.status !== 'CANCELLED' && can('shipments.manage') && so.shipments.every((s) => s.status === 'CANCELLED') && <Button size="sm" leftIcon={Truck} onClick={() => setDialog({ ship: so })}>Create shipment</Button>}>
              <div className="overflow-x-auto">
                <table className="table-base">
                  <thead><tr><th scope="col">Item</th><th scope="col">Qty</th><th scope="col">Price</th><th scope="col">Total</th><th scope="col">Status</th></tr></thead>
                  <tbody>{so.items.map((i) => (
                    <tr key={i.id}><th scope="row" className="font-normal">{i.productId ? <Link to={`/products/${i.productId}`} className="underline underline-offset-4">{i.title}</Link> : i.title}<span className="block text-caption text-brown-muted">{[i.variant, i.sku].filter(Boolean).join(' · ')}</span></th>
                      <td>{i.quantity}</td><td>{money(i.unitPriceMinor)}</td><td>{money(i.lineTotalMinor)}</td><td><StatusBadge status={i.status} /></td></tr>
                  ))}</tbody>
                </table>
              </div>
              {so.shipments.map((s) => (
                <div key={s.id} className="mt-3 rounded-md border border-line p-3 text-small">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span><strong className="text-brown">{s.carrier ?? 'Courier not set'}</strong>{s.trackingNumber && ` · ${s.trackingNumber}`}{s.trackingUrl && <> · <a href={s.trackingUrl} target="_blank" rel="noreferrer" className="text-pink underline">Track</a></>}</span>
                    <span className="flex items-center gap-2"><StatusBadge status={s.status} text={text(SHIPMENT_STATUSES, s.status)} />{can('shipments.manage') && !['DELIVERED', 'RTO_DELIVERED', 'CANCELLED'].includes(s.status) && <Button size="sm" variant="neutral" onClick={() => setDialog({ update: s })}>Update</Button>}</span>
                  </div>
                  {s.events.length > 0 && <ol className="mt-2 space-y-1 text-caption text-brown-muted">{s.events.map((e) => <li key={e.id}>{formatDateTime(e.at)} · {text(SHIPMENT_STATUSES, e.status)}{e.location && ` · ${e.location}`}{e.description && ` · ${e.description}`}</li>)}</ol>}
                </div>
              ))}
            </Section>
          ))}
          {o.returns.length > 0 && (
            <Section title="Returns"><ul className="space-y-2">{o.returns.map((r) => <ReturnRow key={r.id} order={o} ret={r} item={items.get(r.orderItemId)} canManage={can('orders.manage')} />)}</ul></Section>
          )}
          {o.refunds.length > 0 && (
            <Section title="Refunds">
              <ul className="space-y-2 text-small">{o.refunds.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-line p-3">
                  <span><strong className="text-brown">{money(r.amountMinor)}</strong> · {r.reason}<span className="block text-caption text-brown-muted">Requested by {r.requestedBy ?? 'system'} {formatDateTime(r.createdAt)}{r.approvedBy && ` · approved by ${r.approvedBy}`}{r.reference && ` · ref ${r.reference}`}{(r.decisionNote || r.failureReason) && ` · ${r.decisionNote ?? r.failureReason}`}</span></span>
                  <span className="flex items-center gap-2"><StatusBadge status={r.status} /><RefundActions refund={r} invalidate={keys(o.id)} /></span>
                </li>
              ))}</ul>
            </Section>
          )}
        </div>
        <div className="space-y-5">
          <Section title="Customer">
            <DetailList items={[['Name', o.customer.id ? <Link to={`/customers/${o.customer.id}`} className="text-pink underline underline-offset-4">{o.customer.name}</Link> : o.customer.name], ['E-mail', o.customer.email], ['Mobile', o.customer.phone], ['Note', o.customerNote]]} />
            {o.shippingAddress && <><h3 className="mt-3 text-small font-medium text-brown">Ship to</h3><p className="text-small">{o.shippingAddress.fullName}, {[o.shippingAddress.line1, o.shippingAddress.line2, o.shippingAddress.landmark].filter(Boolean).join(', ')}, {o.shippingAddress.city}, {o.shippingAddress.state} {o.shippingAddress.pincode} · {o.shippingAddress.phone}</p></>}
          </Section>
          <Section title="Payment">
            <DetailList items={[['Subtotal', money(o.subtotalMinor)], ['Discount', o.discountMinor ? `− ${money(o.discountMinor)}${o.couponCode ? ` (${o.couponCode})` : ''}` : null], ['Shipping', money(o.shippingMinor)], ['Tax', o.taxMinor ? money(o.taxMinor) : null], ['Total', <strong key="t">{money(o.totalMinor)}</strong>], ['Method', o.paymentMethod === 'COD' ? 'Cash on delivery' : 'Online'], ['Paid', money(o.capturedMinor)], ['Refundable', money(o.refundableMinor)]]} />
            {o.payments.length > 0 && <ul className="mt-3 space-y-1 text-caption text-brown-muted">{o.payments.map((p) => <li key={p.id}>{p.provider} {p.method ?? ''} · {money(p.amountMinor)} · {p.status.toLowerCase()}{p.providerPaymentId && ` · ${p.providerPaymentId}`}{p.failureReason && ` · ${p.failureReason}`}</li>)}</ul>}
          </Section>
          <Section title="History">
            <ol className="space-y-2 text-small">{o.history.map((h) => <li key={h.id} className="border-l-2 border-line pl-3"><p className="font-medium text-brown">{text(ORDER_STATUSES, h.to)}</p>{h.note && <p>{h.note}</p>}<p className="text-caption text-brown-muted">{formatDateTime(h.at)} · {h.actor}</p></li>)}</ol>
          </Section>
        </div>
      </div>

      {dialog?.ship && <NewShipment orderId={o.id} sellerOrder={dialog.ship} onClose={() => setDialog(null)} />}
      {dialog?.update && <UpdateShipment orderId={o.id} shipment={dialog.update} onClose={() => setDialog(null)} />}
      {dialog === 'return' && <NewReturn order={o} onClose={() => setDialog(null)} />}
      {dialog === 'refund' && <NewRefund order={o} onClose={() => setDialog(null)} />}
      <ConfirmDialog open={dialog === 'cancel'} title={`Cancel order ${o.orderNumber}?`}
        message={`Stock goes back on sale${o.capturedMinor ? ` and a refund of ${money(o.refundableMinor)} is requested for finance to approve` : ''}. This cannot be undone.`}
        reasonLabel="Reason (kept with the order)" confirmLabel="Cancel order" tone="danger" loading={cancel.isPending}
        onConfirm={(r) => cancel.mutate(r)} onCancel={() => setDialog(null)} />
    </>
  );
}
