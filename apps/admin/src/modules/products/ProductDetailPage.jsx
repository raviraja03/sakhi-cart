import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Download, ExternalLink, Pencil } from 'lucide-react';
import { useCan } from '../../auth/authStore.js';
import { Badge, Button, Checkbox, Field, Input, Textarea } from '../../components/ui/controls.jsx';
import { DetailList, PageHeader, Section } from '../../components/ui/data.jsx';
import { ConfirmDialog, ErrorState, Modal, Skeleton } from '../../components/ui/feedback.jsx';
import StatusBadge from '../../components/ui/StatusBadge.jsx';
import { useToast } from '../../components/ui/toastContext.js';
import { useAction, useAdminGet } from '../../hooks/useList.js';
import { download, errorText, request, saveFile } from '../../lib/api.js';
import { formatDateTime, label, money } from '../../lib/format.js';
import ProductEditor from './ProductEditor.jsx';
import { PRODUCT_STATUSES } from './labels.js';

const storefront = (import.meta.env.VITE_STOREFRONT_URL || '').replace(/\/+$/, '');
const statusLabel = (s) => PRODUCT_STATUSES.find(([v]) => v === s)?.[1] ?? label(s);
const LIVE = ['APPROVED', 'ACTIVE', 'OUT_OF_STOCK', 'INACTIVE'];

function Claim({ product, claim, canVerify }) {
  const toast = useToast();
  const [rejecting, setRejecting] = useState(false);
  const invalidate = [['product', product.id], 'products'];
  const verify = useAction(() => request(`/admin/products/${product.id}/claims/${claim.id}/verify`, { method: 'POST', body: {} }), { success: `${claim.label} verified. The badge is now public.`, invalidate });
  const reject = useAction((reason) => request(`/admin/products/${product.id}/claims/${claim.id}/reject`, { method: 'POST', body: { reason } }), { success: 'Claim rejected.', invalidate, onSuccess: () => setRejecting(false) });
  const get = (path) => download(path).then(saveFile).catch((e) => toast.error(errorText(e)));
  const hasEvidence = claim.evidence.length > 0 || claim.onboardingDocumentId;
  return (
    <li className="rounded-md border border-line p-3">
      <div className="flex flex-wrap items-center justify-between gap-2"><p className="font-medium text-brown">{claim.label}</p><StatusBadge status={claim.status} /></div>
      <DetailList className="mt-2" items={[['Reference', claim.referenceCode], ['Seller says', claim.claimText], ['Reviewer note', claim.reviewNote]]} />
      <ul className="mt-2 space-y-1 text-small">
        {claim.evidence.map((e) => <li key={e.id}><Button variant="link" leftIcon={Download} onClick={() => get(`/admin/products/${product.id}/evidence/${e.id}/file`)}>{e.filename}</Button></li>)}
        {claim.onboardingDocumentId && <li><Button variant="link" leftIcon={Download} onClick={() => get(`/admin/products/${product.id}/claims/${claim.id}/document`)}>Onboarding document</Button></li>}
        {!hasEvidence && <li className="text-brown-muted">No evidence uploaded.</li>}
      </ul>
      {canVerify && claim.reviewFlow && (
        <p className="mt-3 text-small"><Link to={`/gi-verifications/${claim.id}`} className="text-pink underline underline-offset-4">Review in GI verification</Link></p>
      )}
      {canVerify && !claim.reviewFlow && (
        <div className="mt-3 flex flex-wrap gap-2">
          {claim.status !== 'VERIFIED' && <Button size="sm" variant="green" disabled={!hasEvidence} loading={verify.isPending} onClick={() => verify.mutate()}>Verify</Button>}
          {claim.status !== 'REJECTED' && <Button size="sm" variant="neutral" onClick={() => setRejecting(true)}>{claim.status === 'VERIFIED' ? 'Withdraw verification' : 'Reject'}</Button>}
        </div>
      )}
      <ConfirmDialog open={rejecting} title={claim.status === 'VERIFIED' ? `Withdraw the ${claim.label} verification?` : `Reject the ${claim.label} claim?`}
        message="The badge is removed from the storefront. The seller sees your reason." reasonLabel="Reason (shown to the seller)" confirmLabel="Reject claim" tone="danger"
        loading={reject.isPending} onConfirm={(r) => reject.mutate(r)} onCancel={() => setRejecting(false)} />
    </li>
  );
}

function ApproveDialog({ product, onClose }) {
  const [publish, setPublish] = useState(Boolean(product.resumeSaleOnApproval));
  const [note, setNote] = useState('');
  const approve = useAction(() => request(`/admin/products/${product.id}/approve`, { method: 'POST', body: { publish, ...(note.trim() && { note: note.trim() }) } }), {
    success: publish ? 'Approved and put on sale.' : 'Approved. The seller can now put it on sale.', invalidate: [['product', product.id], 'products', 'dashboard'], onSuccess: onClose,
  });
  return (
    <Modal open onClose={onClose} size="sm" title="Approve this product?"
      footer={<div className="flex justify-end gap-2"><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="green" loading={approve.isPending} onClick={() => approve.mutate()}>Approve</Button></div>}>
      <Checkbox label="Put it on sale now" description={product.resumeSaleOnApproval ? 'It was on sale before this change.' : 'Otherwise the seller puts it on sale.'} checked={publish} onChange={(e) => setPublish(e.target.checked)} />
      <Field className="mt-3" label="Note (optional, in the product's history)">{(f) => <Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} {...f} />}</Field>
    </Modal>
  );
}

export default function ProductDetailPage() {
  const { id } = useParams();
  const can = useCan();
  const query = useAdminGet(['product', id], `/admin/products/${id}`);
  const [dialog, setDialog] = useState(null);
  const [note, setNote] = useState('');
  const [rank, setRank] = useState('0');
  const invalidate = [['product', id], 'products', 'dashboard'];
  const reject = useAction((reason) => request(`/admin/products/${id}/reject`, { method: 'POST', body: { reason } }), { success: 'Done. The seller sees your reason.', invalidate, onSuccess: () => setDialog(null) });
  const feature = useAction((body) => request(`/admin/products/${id}/featured`, { method: 'PUT', body }), { success: 'Saved.', invalidate });
  const addNote = useAction(() => request(`/admin/products/${id}/notes`, { method: 'POST', body: { note: note.trim() } }), { success: 'Internal note added.', invalidate, onSuccess: () => setNote('') });

  if (query.isPending) return <Skeleton className="h-64 rounded-lg" />;
  if (query.isError) return <ErrorState title="We could not load this product" description={errorText(query.error)} onRetry={() => query.refetch()} />;
  const p = query.data;
  const pending = p.status === 'PENDING_REVIEW';
  const onSale = ['ACTIVE', 'OUT_OF_STOCK'].includes(p.status);

  return (
    <>
      <p className="mb-3 text-small"><Link to="/products" className="text-pink underline underline-offset-4">← Products</Link></p>
      <PageHeader
        title={p.title}
        description={<>By <Link to={`/sellers/${p.seller.id}`} className="underline underline-offset-4">{p.seller.displayName}</Link>{p.submittedAt && ` · submitted ${formatDateTime(p.submittedAt)}`}</>}
        actions={<>
          {pending && can('products.approve') && <Button variant="green" onClick={() => setDialog('approve')}>Approve</Button>}
          {(pending || LIVE.includes(p.status)) && can('products.moderate') && <Button variant="danger" onClick={() => setDialog('reject')}>{pending ? 'Reject' : 'Take down'}</Button>}
          {p.status !== 'ARCHIVED' && can('products.moderate') && <Button variant="neutral" leftIcon={Pencil} onClick={() => setDialog('edit')}>Correct details</Button>}
          {onSale && storefront && <Button as="a" variant="ghost" leftIcon={ExternalLink} href={`${storefront}/products/${p.slug}`} target="_blank" rel="noreferrer">Storefront</Button>}
        </>}
      >
        <div className="mt-2 flex flex-wrap items-center gap-2"><StatusBadge status={p.status} text={statusLabel(p.status)} />{p.isFeatured && <Badge tone="gold">Featured</Badge>}{p.seller.status !== 'ACTIVE' && <Badge tone="pink">Seller {p.seller.status.toLowerCase()}</Badge>}</div>
      </PageHeader>
      {p.moderationNote && <p className="mb-4 rounded-md bg-pink-50 p-3 text-small text-pink-600">Reason given to the seller: {p.moderationNote}</p>}

      <div className="grid gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="space-y-5">
          <Section title="Details">
            <DetailList items={[
              ['Category', p.category && [p.category.parent?.name, p.category.name].filter(Boolean).join(' › ')], ['Craft', p.craft?.name], ['Region', p.region?.name],
              ['Price', `${money(p.priceMinor)}${p.compareAtPriceMinor ? ` (was ${money(p.compareAtPriceMinor)})` : ''}`], ['Materials', p.materials.join(', ')], ['Colour', p.colour],
              ['Dimensions', p.dimensions?.text], ['Care', p.careInstructions], ['Made to order', p.madeToOrder ? `Yes, ${p.leadTimeDays} days` : null], ['Tags', p.tags.join(', ')],
            ]} />
            {p.shortDescription && <p className="mt-3 text-small font-medium">{p.shortDescription}</p>}
            <p className="mt-2 whitespace-pre-line text-small">{p.description}</p>
          </Section>
          <Section title="Photographs">
            {p.media.length === 0 ? <p className="text-small text-brown-muted">No photographs.</p> : (
              <ul className="grid gap-3 sm:grid-cols-3">{p.media.map((m) => <li key={m.id}><a href={m.url} target="_blank" rel="noreferrer"><img src={m.smallUrl} alt={m.altText ?? ''} className="aspect-square w-full rounded object-cover" /></a><p className="mt-1 text-caption text-brown-muted">Alt text: {m.altText || 'missing'}</p></li>)}</ul>
            )}
          </Section>
          <Section title="Variants and stock">
            <div className="overflow-x-auto">
              <table className="table-base">
                <thead><tr><th scope="col">SKU</th><th scope="col">Options</th><th scope="col">Price</th><th scope="col">Available</th></tr></thead>
                <tbody>{p.variants.map((v) => <tr key={v.id} className={v.isActive ? undefined : 'opacity-60'}><th scope="row" className="font-normal">{v.sku}</th><td>{Object.entries(v.options ?? {}).map(([k, val]) => `${k}: ${val}`).join(', ') || '—'}</td><td>{money(v.priceMinor)}</td><td>{v.stock?.available ?? 0}{v.stock?.lowStock && <Badge tone="orange" className="ml-2">Low</Badge>}</td></tr>)}</tbody>
              </table>
            </div>
          </Section>
          <Section title="Classification claims">
            {p.claims.length === 0 ? <p className="text-small text-brown-muted">No GI, ODOP, SHG or Handmade claims.</p> : (
              <>
                <p className="mb-3 text-caption text-brown-muted">Only verified claims show as badges. Evidence files are type-checked but not virus-scanned: open them in a sandboxed viewer.</p>
                <ul className="grid gap-3 md:grid-cols-2">{p.claims.map((c) => <Claim key={`${c.id}-${c.status}`} product={p} claim={c} canVerify={can('products.verify_claims')} />)}</ul>
              </>
            )}
          </Section>
        </div>
        <div className="space-y-5">
          {can('collections.manage') && (
            <Section title="Featured">
              <p className="mb-3 text-small text-brown-muted">Featured products lead the popular sort and the homepage best-sellers. Lower rank shows first.</p>
              {p.isFeatured
                ? <Button variant="neutral" loading={feature.isPending} onClick={() => feature.mutate({ featured: false })}>Stop featuring</Button>
                : (
                  <div className="flex items-end gap-2">
                    <Field label="Rank">{(f) => <Input type="number" min="0" max="1000" className="w-24" value={rank} onChange={(e) => setRank(e.target.value)} {...f} />}</Field>
                    <Button disabled={!onSale} loading={feature.isPending} onClick={() => feature.mutate({ featured: true, rank: Number(rank || 0) })}>Feature</Button>
                  </div>
                )}
              {!onSale && !p.isFeatured && <p className="mt-2 text-caption text-brown-muted">Only products on the storefront can be featured.</p>}
            </Section>
          )}
          {can('products.moderate') && (
            <Section title="Internal note">
              <Field label="Note (never shown to the seller)">{(f) => <Textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} {...f} />}</Field>
              <Button className="mt-2" size="sm" disabled={note.trim().length < 2} loading={addNote.isPending} onClick={() => addNote.mutate()}>Add note</Button>
            </Section>
          )}
          <Section title="History">
            <ol className="space-y-3 text-small">
              {p.history.map((h) => (
                <li key={h.id} className="border-l-2 border-line pl-3">
                  <p className="font-medium text-brown">{h.kind === 'NOTE' ? 'Note' : h.kind === 'CLAIM' ? `${h.claimType} claim: ${label(h.toStatus)}` : statusLabel(h.toStatus)}{h.internal && <Badge className="ml-2">Internal</Badge>}</p>
                  {h.note && <p>{h.note}</p>}
                  <p className="text-caption text-brown-muted">{formatDateTime(h.at)}{h.by ? ` · ${h.by}` : ''}</p>
                </li>
              ))}
            </ol>
          </Section>
        </div>
      </div>

      {dialog === 'approve' && <ApproveDialog product={p} onClose={() => setDialog(null)} />}
      {dialog === 'edit' && <ProductEditor product={p} onClose={() => setDialog(null)} />}
      <ConfirmDialog open={dialog === 'reject'} title={pending ? 'Reject this product?' : 'Take this product down?'}
        message={pending ? 'The seller sees your reason and can fix the listing and submit it again.' : 'It leaves the storefront at once. The seller sees your reason and must resubmit it for review.'}
        reasonLabel="Reason (shown to the seller)" confirmLabel={pending ? 'Reject' : 'Take down'} tone="danger"
        loading={reject.isPending} onConfirm={(r) => reject.mutate(r)} onCancel={() => setDialog(null)} />
    </>
  );
}
