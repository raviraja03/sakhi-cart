import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Download } from 'lucide-react';
import Badge from '../../components/ui/Badge.jsx';
import Button from '../../components/ui/Button.jsx';
import Checkbox from '../../components/ui/Checkbox.jsx';
import ErrorState from '../../components/ui/ErrorState.jsx';
import FormField from '../../components/ui/FormField.jsx';
import Input from '../../components/ui/Input.jsx';
import { Skeleton } from '../../components/ui/Skeleton.jsx';
import Textarea from '../../components/ui/Textarea.jsx';
import { useToast } from '../../components/ui/toast/useToast.js';
import { useAdminAuthStore } from '../../features/auth/authStore.js';
import { errorText } from '../../features/auth/helpers.js';
import { moderation, saveDownload, useModerationAction, useModerationProduct } from '../../features/catalogue/catalogueApi.js';
import { CLAIM_HELP, CLAIM_STATUS, PRODUCT_STATUS } from '../../features/catalogue/labels.js';
import { AdminPage } from '../../features/catalogue/PortalShell.jsx';
import { priceSummary } from '../../features/catalogue/helpers.js';
import { HistoryList, Panel } from '../../features/catalogue/ProductPanels.jsx';
import { formatINR } from '../../lib/format.js';

const Row = ({ label, children }) => (children ? <div className="grid grid-cols-[10rem_1fr] gap-2 py-1.5"><dt className="text-brown-muted">{label}</dt><dd className="text-ink">{children}</dd></div> : null);

function Decision({ product, can }) {
  const toast = useToast();
  const api = moderation(product.id);
  const [publish, setPublish] = useState(Boolean(product.resumeSaleOnApproval));
  const [note, setNote] = useState('');
  const [reason, setReason] = useState('');
  const approve = useModerationAction(product.id, () => api.approve({ publish, ...(note.trim() && { note: note.trim() }) }));
  const reject = useModerationAction(product.id, () => api.reject(reason.trim()));
  const addNote = useModerationAction(product.id, () => api.note(note.trim()));
  const pending = product.status === 'PENDING_REVIEW';
  const live = ['APPROVED', 'ACTIVE', 'OUT_OF_STOCK', 'INACTIVE'].includes(product.status);
  const onError = (e) => toast.error(errorText(e));

  return (
    <Panel title="Decision" id="decision-title">
      <p className="mb-4 flex flex-wrap items-center gap-2"><Badge tone={PRODUCT_STATUS[product.status]?.tone}>{PRODUCT_STATUS[product.status]?.label}</Badge><span className="text-small text-brown-muted">{PRODUCT_STATUS[product.status]?.text}</span></p>
      <FormField label="Note (optional; shown in the product's history)">{(f) => <Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} {...f} />}</FormField>
      {pending && can.approve && (
        <div className="mt-4 space-y-3">
          <Checkbox label="Put on sale now" description={product.resumeSaleOnApproval ? 'It was on sale before this change, so it normally goes straight back.' : 'Otherwise the seller puts it on sale.'} checked={publish} onChange={(e) => setPublish(e.target.checked)} />
          <Button variant="green" loading={approve.isPending} onClick={() => approve.mutate(undefined, { onSuccess: () => toast.success('Approved.'), onError })}>Approve</Button>
        </div>
      )}
      {(pending || live) && can.moderate && (
        <div className="mt-6 space-y-3 border-t border-line pt-4">
          <FormField label={pending ? 'Reason for rejection (the seller sees this)' : 'Reason for taking it down (the seller sees this)'}>
            {(f) => <Textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={1000} {...f} />}
          </FormField>
          <Button variant="secondary" disabled={reason.trim().length < 5} loading={reject.isPending} onClick={() => reject.mutate(undefined, { onSuccess: () => { toast.success(pending ? 'Rejected.' : 'Taken down.'); setReason(''); }, onError })}>
            {pending ? 'Reject' : 'Take down'}
          </Button>
        </div>
      )}
      {can.moderate && (
        <div className="mt-4">
          <Button size="sm" variant="neutral" disabled={note.trim().length < 2} loading={addNote.isPending} onClick={() => addNote.mutate(undefined, { onSuccess: () => { toast.success('Internal note added.'); setNote(''); }, onError })}>Add as internal note</Button>
        </div>
      )}
    </Panel>
  );
}

function Featured({ product }) {
  const toast = useToast();
  const [rank, setRank] = useState('0');
  const feature = useModerationAction(product.id, (body) => moderation(product.id).feature(body));
  const onSale = ['ACTIVE', 'OUT_OF_STOCK'].includes(product.status);
  return (
    <Panel title="Featured" id="featured-title">
      <p className="mb-3 text-small text-brown-muted">Featured products lead the “popular” sort and the homepage best-seller rail. Lower rank shows first.</p>
      <div className="flex flex-wrap items-end gap-2">
        {!product.isFeatured && <FormField label="Rank">{(f) => <Input type="number" min="0" max="1000" className="w-24" value={rank} onChange={(e) => setRank(e.target.value)} {...f} />}</FormField>}
        <Button variant={product.isFeatured ? 'neutral' : 'primary'} disabled={!product.isFeatured && !onSale} loading={feature.isPending}
          onClick={() => feature.mutate(product.isFeatured ? { featured: false } : { featured: true, rank: Number(rank || 0) }, { onSuccess: () => toast.success('Saved.'), onError: (e) => toast.error(errorText(e)) })}>
          {product.isFeatured ? 'Stop featuring' : 'Feature this product'}
        </Button>
      </div>
      {!onSale && !product.isFeatured && <p className="mt-2 text-caption text-brown-muted">Only products on the storefront can be featured.</p>}
    </Panel>
  );
}

function ClaimReview({ product, claim, canVerify }) {
  const toast = useToast();
  const api = moderation(product.id);
  const [reason, setReason] = useState('');
  const verify = useModerationAction(product.id, () => api.verifyClaim(claim.id));
  const reject = useModerationAction(product.id, () => api.rejectClaim(claim.id, reason.trim()));
  const onError = (e) => toast.error(errorText(e));
  const hasEvidence = claim.evidence.length > 0 || claim.onboardingDocumentId;
  return (
    <li className="rounded-md border border-line p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-medium text-brown">{claim.label}</h3>
        <Badge size="sm" tone={CLAIM_STATUS[claim.status]?.tone}>{CLAIM_STATUS[claim.status]?.label}</Badge>
      </div>
      <p className="mt-1 text-caption text-brown-muted">{CLAIM_HELP[claim.type]}</p>
      <dl className="mt-2 text-small">
        <Row label="Reference">{claim.referenceCode}</Row>
        <Row label="Seller says">{claim.claimText}</Row>
        <Row label="Reviewer note">{claim.reviewNote}</Row>
      </dl>
      <ul className="mt-2 space-y-1 text-small">
        {claim.evidence.map((e) => (
          <li key={e.id}><Button size="sm" variant="link" leftIcon={Download} onClick={() => api.downloadEvidence(e.id).then(saveDownload).catch(onError)}>{e.filename}</Button></li>
        ))}
        {claim.onboardingDocumentId && <li><Button size="sm" variant="link" leftIcon={Download} onClick={() => api.downloadClaimDocument(claim.id).then(saveDownload).catch(onError)}>Onboarding document</Button></li>}
        {!hasEvidence && <li className="text-brown-muted">No evidence uploaded.</li>}
      </ul>
      {canVerify && (
        <div className="mt-3 space-y-2">
          <p className="text-caption text-brown-muted">Open evidence files in a sandboxed viewer: uploads are type-checked but not virus-scanned yet.</p>
          {claim.status !== 'VERIFIED' && <Button size="sm" variant="green" disabled={!hasEvidence} loading={verify.isPending} onClick={() => verify.mutate(undefined, { onSuccess: () => toast.success('Claim verified. The badge is now public.'), onError })}>Verify</Button>}
          {claim.status !== 'REJECTED' && (
            <div className="flex flex-wrap items-end gap-2">
              <FormField label={claim.status === 'VERIFIED' ? 'Reason to withdraw the verification' : 'Reason (the seller sees this)'} className="min-w-[16rem] flex-1">
                {(f) => <Input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={1000} {...f} />}
              </FormField>
              <Button size="sm" variant="secondary" disabled={reason.trim().length < 5} loading={reject.isPending} onClick={() => reject.mutate(undefined, { onSuccess: () => { toast.success('Claim rejected.'); setReason(''); }, onError })}>
                {claim.status === 'VERIFIED' ? 'Withdraw verification' : 'Reject'}
              </Button>
            </div>
          )}
        </div>
      )}
    </li>
  );
}

function Detail({ id }) {
  const query = useModerationProduct(id);
  const permissions = useAdminAuthStore((s) => s.user?.permissions ?? []);
  const can = { approve: permissions.includes('products.approve'), moderate: permissions.includes('products.moderate'), verify: permissions.includes('products.verify_claims'), feature: permissions.includes('collections.manage') };
  if (query.isPending) return <Skeleton className="h-96 rounded-lg" />;
  if (query.isError) return <ErrorState title="We could not load this product" description={errorText(query.error)} onRetry={() => query.refetch()} />;
  const p = query.data;
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,1.4fr)]">
      <div className="space-y-6">
        <Panel title={p.title} id="product-title">
          <dl className="text-small">
            <Row label="Seller">{p.seller && <>{p.seller.displayName}{p.seller.status !== 'ACTIVE' && ` (${p.seller.status.toLowerCase()})`}</>}</Row>
            <Row label="Category">{p.category && [p.category.parent?.name, p.category.name].filter(Boolean).join(' › ')}</Row>
            <Row label="Craft">{p.craft?.name}</Row>
            <Row label="Region">{p.region?.name}</Row>
            <Row label="Price">{priceSummary(p)}</Row>
            <Row label="Materials">{p.materials.join(', ')}</Row>
            <Row label="Colour">{p.colour}</Row>
            <Row label="Dimensions">{p.dimensions?.text}</Row>
            <Row label="Care">{p.careInstructions}</Row>
            <Row label="Made to order">{p.madeToOrder ? `Yes, ${p.leadTimeDays} days` : null}</Row>
            <Row label="Summary">{p.shortDescription}</Row>
          </dl>
          <h3 className="mt-4 text-small font-medium text-brown">Description</h3>
          <p className="mt-1 whitespace-pre-line text-small text-ink">{p.description}</p>
          {['ACTIVE', 'OUT_OF_STOCK'].includes(p.status) && <p className="mt-3"><Link to={`/products/${p.slug}`} className="text-small text-pink underline underline-offset-4">View on the storefront</Link></p>}
        </Panel>
        <Panel title="Photographs" id="photos-title">
          {p.media.length === 0 ? <p className="text-small text-brown-muted">No photos.</p> : (
            <ul className="grid gap-3 sm:grid-cols-3">{p.media.map((m) => <li key={m.id}><a href={m.url} target="_blank" rel="noreferrer"><img src={m.smallUrl} alt={m.altText ?? ''} className="aspect-square w-full rounded object-cover" /></a><p className="mt-1 text-caption text-brown-muted">Alt: {m.altText}</p></li>)}</ul>
          )}
        </Panel>
        <Panel title="Variants" id="variants-title">
          <table className="w-full text-small">
            <thead className="text-left text-brown"><tr><th scope="col" className="p-2">SKU</th><th scope="col" className="p-2">Options</th><th scope="col" className="p-2">Price</th><th scope="col" className="p-2">Available</th></tr></thead>
            <tbody className="divide-y divide-line">
              {p.variants.map((v) => (
                <tr key={v.id} className={v.isActive ? undefined : 'opacity-60'}>
                  <td className="p-2">{v.sku}</td>
                  <td className="p-2">{Object.entries(v.options ?? {}).map(([k, val]) => `${k}: ${val}`).join(', ') || '—'}</td>
                  <td className="p-2">{formatINR(v.priceMinor)}{v.compareAtPriceMinor ? <s className="ml-1 text-brown-muted">{formatINR(v.compareAtPriceMinor)}</s> : null}</td>
                  <td className="p-2">{v.stock?.available ?? 0}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
        <Panel title="Claims" id="claims-title">
          {p.claims.length === 0 ? <p className="text-small text-brown-muted">The seller has made no GI, ODOP, SHG or Handmade claims.</p> : (
            <ul className="grid gap-4 md:grid-cols-2">{p.claims.map((c) => <ClaimReview key={`${c.id}-${c.status}`} product={p} claim={c} canVerify={can.verify} />)}</ul>
          )}
        </Panel>
      </div>
      <div className="space-y-6">
        {(can.approve || can.moderate) && <Decision key={`${p.status}-${p.updatedAt}`} product={p} can={can} />}
        {can.feature && <Featured key={`f-${p.isFeatured}`} product={p} />}
        <Panel title="History" id="history-title"><HistoryList history={p.history} showInternal /></Panel>
      </div>
    </div>
  );
}

export default function AdminProductDetailPage() {
  const { id } = useParams();
  return (
    <AdminPage title="Review product" description="Check the listing, its photos and evidence, then decide.">
      <p className="mb-4 text-small"><Link to="/admin/products" className="text-pink underline underline-offset-4">← Back to the list</Link></p>
      <Detail id={id} />
    </AdminPage>
  );
}
