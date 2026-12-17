import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { RotateCcw } from 'lucide-react';
import Button from '../../components/ui/Button.jsx';
import Checkbox from '../../components/ui/Checkbox.jsx';
import EmptyState from '../../components/ui/EmptyState.jsx';
import ErrorState from '../../components/ui/ErrorState.jsx';
import FormField from '../../components/ui/FormField.jsx';
import Input from '../../components/ui/Input.jsx';
import Modal from '../../components/ui/Modal.jsx';
import { Skeleton } from '../../components/ui/Skeleton.jsx';
import Textarea from '../../components/ui/Textarea.jsx';
import { useToast } from '../../components/ui/toast/useToast.js';
import { errorText } from '../../features/auth/helpers.js';
import { fieldErrorsOf } from '../../features/catalogue/helpers.js';
import { FilterTabs, Pager, SellerPage, StatusTag } from '../../features/catalogue/PortalShell.jsx';
import { REFUND_STATUS, RETURN_REASONS, RETURN_STATUS, RETURN_TABS } from '../../features/seller/portalLabels.js';
import { useReturnAction, useSellerReturns } from '../../features/seller/portalApi.js';
import { formatDateTime, formatINR } from '../../lib/format.js';

const DIALOG = {
  approve: { title: 'Accept this return', button: 'Accept return', text: 'The customer will be asked to send the item back to you. When it arrives, mark it as received.' },
  reject: { title: 'Do not accept this return', button: 'Do not accept', text: 'The customer reads your reason. Be clear and polite; our support team may review it.' },
  receive: { title: 'Item received', button: 'Confirm received', text: 'Confirm only when the item is back with you. Our finance team then refunds the customer.' },
};

function ActionDialog({ ret, action, onClose }) {
  const toast = useToast();
  const [note, setNote] = useState('');
  const [restock, setRestock] = useState(true);
  const run = useReturnAction();
  const errors = fieldErrorsOf(run.error);
  const d = DIALOG[action];
  return (
    <Modal open onClose={onClose} title={d.title} size="sm">
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          const body = { ...(note.trim() && { note: note.trim() }), ...(action === 'receive' && { restock }) };
          run.mutate({ id: ret.id, action, body }, { onSuccess: () => { toast.success('Return updated.'); onClose(); } });
        }}
      >
        <p className="text-small text-brown-muted">{d.text}</p>
        <FormField label={action === 'reject' ? 'Reason for the customer' : 'Note'} required={action === 'reject'} hint={action === 'reject' ? null : 'Optional'} error={errors.note}>
          {(f) => <Textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} required={action === 'reject'} {...f} />}
        </FormField>
        {action === 'receive' && <Checkbox label="Put it back in stock" description="Untick if the item is damaged and cannot be sold again." checked={restock} onChange={(e) => setRestock(e.target.checked)} />}
        {run.error && !Object.keys(errors).length && <p role="alert" className="text-small text-pink-600">{errorText(run.error)}</p>}
        <div className="flex justify-end gap-2"><Button variant="ghost" onClick={onClose}>Back</Button><Button type="submit" loading={run.isPending}>{d.button}</Button></div>
      </form>
    </Modal>
  );
}

function Returns() {
  const [params, setParams] = useSearchParams();
  const status = params.get('status') ?? 'OPEN';
  const [q, setQ] = useState(params.get('q') ?? '');
  const [page, setPage] = useState(1);
  const [dialog, setDialog] = useState(null);
  const query = useSellerReturns({ status, q: q.trim(), page });
  const counts = query.data?.meta?.statusCounts ?? {};
  const count = (key) => {
    if (key === '') return Object.values(counts).reduce((a, b) => a + b, 0);
    if (key === 'OPEN') return (counts.REQUESTED ?? 0) + (counts.APPROVED ?? 0) + (counts.RECEIVED ?? 0);
    return counts[key] ?? 0;
  };

  return (
    <div className="space-y-5">
      <p className="text-small text-brown-muted">When a customer asks to return an item, you decide: accept it, or explain why not. Refunds are sent by the Sakhi Cart finance team.</p>
      <form role="search" aria-label="Find a return" className="w-full max-w-xs" onSubmit={(e) => e.preventDefault()}>
        <FormField label="Return or order number">{(f) => <Input value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} {...f} />}</FormField>
      </form>
      <FilterTabs tabs={RETURN_TABS} value={status} counts={count} label="Filter returns" onChange={(v) => { setParams(v === 'OPEN' ? {} : { status: v }); setPage(1); }} />

      {query.isPending && <Skeleton className="h-48 rounded-lg" />}
      {query.isError && <ErrorState title="We could not load return requests" description={errorText(query.error)} onRetry={() => query.refetch()} />}
      {query.data && (query.data.data.length === 0 ? (
        <div className="rounded-lg border border-line bg-white"><EmptyState icon={RotateCcw} title="No return requests here" description="That is good news. Requests from customers will appear here." /></div>
      ) : (
        <ul className="space-y-4">
          {query.data.data.map((r) => (
            <li key={r.id} className="rounded-lg border border-line bg-white p-4 shadow-card">
              <div className="flex gap-4">
                {r.item.imageUrl ? <img src={r.item.imageUrl} alt="" className="size-16 shrink-0 rounded object-cover" loading="lazy" /> : <span className="size-16 shrink-0 rounded bg-brown-50" aria-hidden="true" />}
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium">{r.returnNumber}</span>
                    <StatusTag meta={RETURN_STATUS[r.status]} fallback={r.status} size="sm" />
                  </div>
                  <p className="text-small">{r.quantity} × {r.item.title}{r.item.variant ? ` (${r.item.variant})` : ''} · {formatINR(r.valueMinor)}</p>
                  <p className="text-caption text-brown-muted">
                    Order {r.sellerOrderId ? <Link to={`/seller/orders/${r.sellerOrderId}`} className="text-pink underline underline-offset-4">{r.orderNumber}</Link> : r.orderNumber} · requested {formatDateTime(r.createdAt)}
                  </p>
                </div>
              </div>
              <div className="mt-3 rounded-md bg-brown-50 p-3 text-small">
                <p><strong>Reason:</strong> {RETURN_REASONS[r.reasonCode] ?? r.reasonCode}</p>
                {r.reasonText && <p className="mt-1">“{r.reasonText}”</p>}
                {r.decisionNote && <p className="mt-1"><strong>Your answer:</strong> {r.decisionNote}</p>}
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-3">
                {r.refund ? <StatusTag meta={REFUND_STATUS[r.refund.status]} fallback={r.refund.status} size="sm" /> : ['RECEIVED', 'APPROVED'].includes(r.status) && <span className="text-caption text-brown-muted">Refund: not started yet</span>}
                {r.refund && <span className="text-caption text-brown-muted">{formatINR(r.refund.amountMinor)}</span>}
                <span className="flex-1" />
                {r.actions.reject && <Button size="sm" variant="ghost" onClick={() => setDialog({ ret: r, action: 'reject' })}>Do not accept</Button>}
                {r.actions.approve && <Button size="sm" onClick={() => setDialog({ ret: r, action: 'approve' })}>Accept return</Button>}
                {r.actions.receive && <Button size="sm" onClick={() => setDialog({ ret: r, action: 'receive' })}>Item received</Button>}
              </div>
            </li>
          ))}
        </ul>
      ))}
      <Pager pagination={query.data?.meta?.pagination} page={page} onPage={setPage} />
      {dialog && <ActionDialog ret={dialog.ret} action={dialog.action} onClose={() => setDialog(null)} />}
    </div>
  );
}

export default function SellerReturnsPage() {
  return (
    <SellerPage title="Returns" description="Return requests from customers, and their refunds." permission="seller_orders.manage">
      <Returns />
    </SellerPage>
  );
}
