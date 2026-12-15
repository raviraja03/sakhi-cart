import { useState } from 'react';
import { useAuth, useCan } from '../../auth/authStore.js';
import { Button, Field, Input } from '../../components/ui/controls.jsx';
import { ConfirmDialog, Modal } from '../../components/ui/feedback.jsx';
import { useAction } from '../../hooks/useList.js';
import { fieldErrors, request } from '../../lib/api.js';

/**
 * Finance actions on one refund. The API enforces the rules (permission, state, and that the requester cannot approve their
 * own refund); the buttons only reflect them.
 */
export default function RefundActions({ refund, invalidate }) {
  const can = useCan();
  const me = useAuth((s) => s.user?.id);
  const [dialog, setDialog] = useState(null);
  const [reference, setReference] = useState('');
  const act = useAction(({ action, body }) => request(`/admin/refunds/${refund.id}/${action}`, { method: 'POST', body: body ?? {} }), {
    success: (_r, { action }) => ({ approve: 'Refund approved.', reject: 'Refund rejected.', complete: 'Refund completed.', fail: 'Refund marked failed.' }[action]),
    invalidate, onSuccess: () => { setDialog(null); setReference(''); },
  });
  if (!can('refunds.approve')) return null;
  const own = Boolean(me && refund.requestedById === me);
  const errors = fieldErrors(act.error);
  return (
    <div className="flex flex-wrap gap-1.5">
      {refund.status === 'REQUESTED' && <Button size="sm" variant="green" disabled={own} title={own ? 'Someone else must approve a refund you requested.' : undefined} onClick={() => act.mutate({ action: 'approve' })} loading={act.isPending && act.variables?.action === 'approve'}>Approve</Button>}
      {['APPROVED', 'PROCESSING'].includes(refund.status) && <Button size="sm" onClick={() => setDialog('complete')}>Mark paid</Button>}
      {['REQUESTED', 'APPROVED'].includes(refund.status) && <Button size="sm" variant="ghost" onClick={() => setDialog('reject')}>Reject</Button>}
      {['APPROVED', 'PROCESSING'].includes(refund.status) && <Button size="sm" variant="ghost" onClick={() => setDialog('fail')}>Failed</Button>}
      <Modal open={dialog === 'complete'} onClose={() => setDialog(null)} size="sm" title="Record the refund payment"
        footer={<div className="flex justify-end gap-2"><Button variant="ghost" onClick={() => setDialog(null)}>Cancel</Button><Button disabled={reference.trim().length < 4} loading={act.isPending} onClick={() => act.mutate({ action: 'complete', body: { reference: reference.trim() } })}>Mark paid</Button></div>}>
        <p className="mb-3 text-small text-brown-muted">No payment gateway is connected yet: send the money from the bank or UPI first, then record its reference here.</p>
        <Field label="Bank or UPI reference (UTR)" required error={errors.reference}>{(f) => <Input value={reference} onChange={(e) => setReference(e.target.value)} maxLength={80} {...f} />}</Field>
      </Modal>
      <ConfirmDialog open={dialog === 'reject' || dialog === 'fail'} title={dialog === 'fail' ? 'Mark this refund as failed?' : 'Reject this refund?'}
        message={dialog === 'fail' ? 'Use this when the transfer bounced. A new refund can then be requested.' : 'The amount becomes refundable again.'}
        reasonLabel="Reason" confirmLabel={dialog === 'fail' ? 'Mark failed' : 'Reject refund'} tone="danger" loading={act.isPending}
        onConfirm={(note) => act.mutate({ action: dialog, body: { note } })} onCancel={() => setDialog(null)} />
    </div>
  );
}
