import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Download, ExternalLink } from 'lucide-react';
import { useCan } from '../../auth/authStore.js';
import { Badge, Button, Field, Input, Textarea } from '../../components/ui/controls.jsx';
import { DetailList, PageHeader, Section } from '../../components/ui/data.jsx';
import { ConfirmDialog, ErrorState, Modal, Skeleton } from '../../components/ui/feedback.jsx';
import StatusBadge from '../../components/ui/StatusBadge.jsx';
import { useToast } from '../../components/ui/toastContext.js';
import { useAction, useAdminGet } from '../../hooks/useList.js';
import { download, errorText, request, saveFile } from '../../lib/api.js';
import { formatDate, formatDateTime } from '../../lib/format.js';
import { GI_STATUS_LABELS, giStatusLabel } from './labels.js';

const storefront = (import.meta.env.VITE_STOREFRONT_URL || '').replace(/\/+$/, '');
const OPEN = ['PENDING', 'UNDER_REVIEW'];
const CHECKLIST = { giName: 'GI name given', origin: 'Place or state of origin given', evidence: 'At least one document', validity: 'Validity date not in the past' };

const todayIST = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());

function ApproveDialog({ claim, path, invalidate, onClose }) {
  const [validUntil, setValidUntil] = useState(claim.validUntil ?? '');
  const [note, setNote] = useState('');
  const approve = useAction(() => request(`${path}/verify`, { method: 'POST', body: { ...(validUntil && { validUntil }), ...(note.trim() && { note: note.trim() }) } }), {
    success: 'Approved. The Verified GI badge is now on the storefront.', invalidate, onSuccess: onClose,
  });
  const past = validUntil && validUntil < todayIST();
  return (
    <Modal open onClose={onClose} size="sm" title="Approve this GI application?"
      footer={<div className="flex justify-end gap-2"><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="green" disabled={Boolean(past)} loading={approve.isPending} onClick={() => approve.mutate()}>Approve</Button></div>}>
      <p className="text-small text-ink">Approve only after checking the documents against the GI registration. The badge shows until the validity date, if one is set.</p>
      <Field className="mt-3" label="Valid until (optional)" hint="Leave empty if the registration has no end date you can confirm." error={past ? 'The date cannot be in the past.' : undefined}>
        {(f) => <Input type="date" min={todayIST()} value={validUntil} onChange={(e) => setValidUntil(e.target.value)} {...f} />}
      </Field>
      <Field className="mt-3" label="Note (optional, shown to the seller)">{(f) => <Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} {...f} />}</Field>
    </Modal>
  );
}

export default function GiVerificationDetailPage() {
  const { id } = useParams();
  const can = useCan();
  const toast = useToast();
  const query = useAdminGet(['gi-verification', id], `/admin/gi-verifications/${id}`);
  const [dialog, setDialog] = useState(null);
  const data = query.data;
  const path = data ? `/admin/products/${data.product.id}/claims/${data.claim.id}` : '';
  const invalidate = [['gi-verification', id], 'gi-verifications', 'products', 'dashboard'];
  const close = () => setDialog(null);
  const startReview = useAction(() => request(`${path}/start-review`, { method: 'POST', body: {} }), { success: 'Marked as under review.', invalidate });
  const correction = useAction((remarks) => request(`${path}/request-correction`, { method: 'POST', body: { remarks } }), { success: 'Correction requested. The seller sees your remarks.', invalidate, onSuccess: close });
  const reject = useAction((reason) => request(`${path}/reject`, { method: 'POST', body: { reason } }), { success: 'Rejected. The seller sees your reason.', invalidate, onSuccess: close });
  const get = (file) => download(file).then(saveFile).catch((e) => toast.error(errorText(e)));

  if (query.isPending) return <Skeleton className="h-64 rounded-lg" />;
  if (query.isError) return <ErrorState title="We could not load this application" description={errorText(query.error)} onRetry={() => query.refetch()} />;
  const { claim, product, seller, history } = data;
  const open = OPEN.includes(claim.status);
  const approved = claim.status === 'VERIFIED';
  // The API sends the checklist as [{ key, label, done }].
  const checklist = Array.isArray(claim.checklist) ? claim.checklist : [];
  const complete = checklist.length > 0 && checklist.every((c) => c.done);
  const hasDocs = claim.evidence.length > 0 || claim.onboardingDocumentId;

  return (
    <>
      <p className="mb-3 text-small"><Link to="/gi-verifications" className="text-pink underline underline-offset-4">← GI verification</Link></p>
      <PageHeader
        title={claim.giName ?? 'GI application'}
        description={<>{product.title} · {seller.name}{claim.submittedAt && ` · submitted ${formatDateTime(claim.submittedAt)}`}</>}
        actions={<>
          {claim.status === 'PENDING' && <Button variant="neutral" loading={startReview.isPending} onClick={() => startReview.mutate()}>Start review</Button>}
          {open && <Button variant="green" disabled={!complete} onClick={() => setDialog('approve')}>Approve</Button>}
          {open && <Button variant="neutral" onClick={() => setDialog('correction')}>Request correction</Button>}
          {(open || approved) && <Button variant="danger" onClick={() => setDialog('reject')}>{approved ? 'Revoke approval' : 'Reject'}</Button>}
        </>}
      >
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <StatusBadge status={approved && !claim.badgeActive ? 'EXPIRED' : claim.status} text={giStatusLabel(claim.status, claim.badgeActive, claim.validUntil)} />
          {claim.badgeActive && <Badge tone="green">Badge shown on the storefront</Badge>}
        </div>
      </PageHeader>
      {claim.reviewNote && <p className="mb-4 rounded-md bg-pink-50 p-3 text-small text-pink-600">Remarks given to the seller: {claim.reviewNote}</p>}

      <div className="grid gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-5">
          <Section title="Application">
            <DetailList items={[
              ['GI name', claim.giName],
              ['Place of origin', claim.originPlace],
              ['Origin district', claim.originRegion?.name],
              ['Registration or reference no.', claim.referenceCode ?? 'Not given'],
              ['Registered proprietor', claim.giProprietor],
              ['Authorised user', claim.giAuthorisedUser],
              ['Authorised user no.', claim.giAuthorisedUserNumber],
              ['Valid until', claim.validUntil ? formatDate(claim.validUntil) : null],
              ['Seller says', claim.claimText],
              ['Reviewed', claim.reviewedAt ? `${formatDateTime(claim.reviewedAt)}${claim.reviewer ? ` by ${claim.reviewer}` : ''}` : null],
              ['Approved', claim.verifiedAt && approved ? `${formatDateTime(claim.verifiedAt)}${claim.verifiedBy ? ` by ${claim.verifiedBy}` : ''}` : null],
            ]} />
          </Section>
          <Section title="Documents">
            <p className="mb-2 text-caption text-brown-muted">Private files. Each download is recorded in the audit log.</p>
            <ul className="space-y-1 text-small">
              {claim.evidence.map((e) => (
                <li key={e.id}><Button variant="link" leftIcon={Download} onClick={() => get(`/admin/products/${product.id}/evidence/${e.id}/file`)}>{e.filename}</Button></li>
              ))}
              {claim.onboardingDocumentId && <li><Button variant="link" leftIcon={Download} onClick={() => get(`${path}/document`)}>Onboarding document</Button></li>}
              {!hasDocs && <li className="text-brown-muted">No documents uploaded.</li>}
            </ul>
          </Section>
          <Section title="History">
            {history.length === 0 ? <p className="text-small text-brown-muted">No history yet.</p> : (
              <ol className="space-y-3 text-small">
                {history.map((h) => (
                  <li key={h.id} className="border-l-2 border-line pl-3">
                    <p className="font-medium text-brown">
                      {h.fromStatus ? `${GI_STATUS_LABELS[h.fromStatus] ?? h.fromStatus} → ` : ''}{GI_STATUS_LABELS[h.toStatus] ?? h.toStatus}
                      {h.internal && <Badge className="ml-2">Internal</Badge>}
                    </p>
                    <p className="text-caption text-brown-muted">{formatDateTime(h.at)}{h.by ? ` · ${h.by}` : ''}</p>
                    {h.note && <p className="mt-1 text-ink">{h.note}</p>}
                  </li>
                ))}
              </ol>
            )}
          </Section>
        </div>
        <div className="min-w-0 space-y-5">
          {checklist.length > 0 && (
            <Section title="Checklist">
              <ul className="space-y-1 text-small">
                {checklist.map((c) => (
                  <li key={c.key} className={c.done ? 'text-leaf' : 'text-pink-600'}>
                    <span aria-hidden="true">{c.done ? '✓' : '✗'}</span> {CHECKLIST[c.key] ?? c.label}<span className="sr-only">{c.done ? ': done' : ': missing'}</span>
                  </li>
                ))}
              </ul>
              {open && !complete && <p className="mt-2 text-caption text-brown-muted">Approval needs every item. Request a correction instead.</p>}
            </Section>
          )}
          <Section title="Product">
            {product.imageUrl && <img src={product.imageUrl} alt="" className="mb-3 aspect-square w-24 rounded object-cover" loading="lazy" />}
            <DetailList items={[['Title', product.title], ['Status', product.status], ['Category', product.category], ['Craft', product.craft], ['District', product.region]]} />
            <div className="mt-3 flex flex-wrap gap-2">
              {can('products.view') && <Button as={Link} size="sm" variant="ghost" to={`/products/${product.id}`}>Open product</Button>}
              {storefront && ['ACTIVE', 'OUT_OF_STOCK'].includes(product.status) && (
                <Button as="a" size="sm" variant="ghost" leftIcon={ExternalLink} href={`${storefront}/products/${product.slug}`} target="_blank" rel="noreferrer">Storefront</Button>
              )}
            </div>
          </Section>
          <Section title="Seller">
            <DetailList items={[['Name', seller.name], ['Status', seller.status], ['Type', seller.type], ['Location', [seller.district, seller.state].filter(Boolean).join(', ') || null]]} />
            {can('sellers.view') && <Button as={Link} size="sm" variant="ghost" className="mt-3" to={`/sellers/${seller.id}`}>Open seller</Button>}
          </Section>
        </div>
      </div>

      {dialog === 'approve' && <ApproveDialog claim={claim} path={path} invalidate={invalidate} onClose={close} />}
      <ConfirmDialog open={dialog === 'correction'} title="Request a correction?" message="The seller can change the application and its documents, then submit it again."
        reasonLabel="Remarks (shown to the seller)" confirmLabel="Request correction" loading={correction.isPending} onConfirm={(r) => correction.mutate(r)} onCancel={close} />
      <ConfirmDialog open={dialog === 'reject'} title={approved ? 'Revoke this GI approval?' : 'Reject this GI application?'}
        message="No badge is shown on the storefront. The seller sees your reason." reasonLabel="Reason (shown to the seller)" confirmLabel={approved ? 'Revoke approval' : 'Reject'} tone="danger"
        loading={reject.isPending} onConfirm={(r) => reject.mutate(r)} onCancel={close} />
    </>
  );
}
