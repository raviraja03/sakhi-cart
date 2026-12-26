import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Download } from 'lucide-react';
import { useCan } from '../../auth/authStore.js';
import { Badge, Button, Field, Select, Textarea } from '../../components/ui/controls.jsx';
import { DetailList, PageHeader, Section, StatCard } from '../../components/ui/data.jsx';
import { ConfirmDialog, ErrorState, Skeleton } from '../../components/ui/feedback.jsx';
import StatusBadge from '../../components/ui/StatusBadge.jsx';
import { useToast } from '../../components/ui/toastContext.js';
import { useAction, useAdminGet } from '../../hooks/useList.js';
import { download, errorText, request, saveFile } from '../../lib/api.js';
import { count, formatDateTime, label, money } from '../../lib/format.js';
import { APPLICATION_STATUS, sellerTypeLabel } from './labels.js';

/** Decisions. `reason`: true = required (min length), 'optional', or false. The API checks the state machine again. */
const ACTIONS = {
  start: { label: 'Start review', path: 'start-review', from: ['SUBMITTED'], perm: 'sellers.review', reason: false, success: 'Review started.' },
  info: { label: 'Request more information', path: 'request-info', from: ['SUBMITTED', 'UNDER_REVIEW'], perm: 'sellers.review', reason: true, min: 10, reasonLabel: 'What does the applicant need to provide? (shown to them)', success: 'The applicant has been asked for more information.' },
  approve: { label: 'Approve seller', path: 'approve', from: ['UNDER_REVIEW'], perm: 'sellers.approve', reason: 'optional', reasonLabel: 'Approval note (optional)', tone: 'green', success: 'Seller approved. Their seller portal is switched on.' },
  reject: { label: 'Reject application', path: 'reject', from: ['SUBMITTED', 'UNDER_REVIEW', 'MORE_INFO_REQUIRED'], perm: 'sellers.approve', reason: true, min: 10, reasonLabel: 'Reason for rejection (shown to the applicant)', tone: 'danger', success: 'Application rejected.' },
  suspend: { label: 'Suspend seller', path: 'suspend', from: ['APPROVED'], perm: 'sellers.suspend', reason: true, min: 10, reasonLabel: 'Reason (shown to the seller)', tone: 'danger', success: 'Seller suspended. Their products are off the storefront and their sessions ended.' },
  reinstate: { label: 'Reinstate seller', path: 'reinstate', from: ['SUSPENDED'], perm: 'sellers.suspend', reason: 'optional', reasonLabel: 'Note (optional)', tone: 'green', success: 'Seller reinstated.' },
};

function Documents({ seller, canReview }) {
  const toast = useToast();
  const [rejecting, setRejecting] = useState(null);
  const review = useAction(({ docId, decision, note }) => request(`/admin/sellers/${seller.id}/documents/${docId}/review`, { method: 'POST', body: { decision, ...(note && { note }) } }), {
    success: (_r, a) => (a.decision === 'APPROVED' ? 'Document approved.' : 'Document rejected; the applicant can replace it.'),
    invalidate: [['seller', seller.id]],
    onSuccess: () => setRejecting(null),
  });
  const open = (doc) => download(`/admin/sellers/${seller.id}/documents/${doc.id}/file`).then(saveFile).catch((e) => toast.error(errorText(e)));
  return (
    <Section title="Documents">
      {seller.applicationStatus === 'SUBMITTED' && canReview && <p className="mb-3 text-small text-brown-muted">Start the review to approve or reject documents.</p>}
      <p className="mb-3 text-caption text-brown-muted">Files are type-checked but not virus-scanned yet: open them in a sandboxed viewer.</p>
      {seller.documents.length === 0 ? <p className="text-small text-brown-muted">No documents uploaded.</p> : (
        <ul className="divide-y divide-line rounded-md border border-line">
          {seller.documents.map((d) => (
            <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-small">
              <span><strong className="text-brown">{label(d.documentType)}</strong> · {d.filename} · {Math.ceil(d.sizeBytes / 1024)} KB{d.reviewNote && <span className="block text-caption text-brown-muted">Note: {d.reviewNote}</span>}</span>
              <span className="flex flex-wrap items-center gap-2">
                <StatusBadge status={d.reviewStatus} />
                <Button size="sm" variant="neutral" leftIcon={Download} onClick={() => open(d)} aria-label={`Download ${d.filename}`}>Open</Button>
                {canReview && seller.applicationStatus === 'UNDER_REVIEW' && d.reviewStatus !== 'APPROVED' && (
                  <>
                    <Button size="sm" variant="green" loading={review.isPending && review.variables?.docId === d.id} onClick={() => review.mutate({ docId: d.id, decision: 'APPROVED' })} aria-label={`Approve ${d.filename}`}>Approve</Button>
                    <Button size="sm" variant="ghost" onClick={() => setRejecting(d)} aria-label={`Reject ${d.filename}`}>Reject</Button>
                  </>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
      <ConfirmDialog
        open={Boolean(rejecting)}
        title={`Reject ${rejecting ? label(rejecting.documentType) : ''}?`}
        reasonLabel="What is wrong with it? (shown to the applicant)"
        confirmLabel="Reject document"
        tone="danger"
        loading={review.isPending}
        onConfirm={(note) => review.mutate({ docId: rejecting.id, decision: 'REJECTED', note })}
        onCancel={() => setRejecting(null)}
      />
    </Section>
  );
}

function Performance({ sellerId }) {
  const [days, setDays] = useState(90);
  const q = useAdminGet(['seller-performance', sellerId, days], `/admin/sellers/${sellerId}/performance?days=${days}`);
  const d = q.data;
  return (
    <Section
      title="Performance"
      actions={<Select aria-label="Period" value={days} onChange={(e) => setDays(Number(e.target.value))} className="min-h-8 w-auto"><option value={30}>30 days</option><option value={90}>90 days</option><option value={365}>12 months</option></Select>}
    >
      {q.isPending && <Skeleton className="h-24" />}
      {q.isError && <ErrorState description={errorText(q.error)} onRetry={() => q.refetch()} />}
      {d && (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard label="Sales" value={money(d.salesMinor)} hint={`${count(d.unitsSold)} units`} />
            <StatCard label="Orders" value={count(d.orders)} hint={`${count(d.deliveredOrders)} delivered`} />
            <StatCard label="Cancellation rate" value={`${d.cancellationRate}%`} hint={`${count(d.cancelledOrders)} cancelled`} tone={d.cancellationRate > 10 ? 'alert' : undefined} />
            <StatCard label="Return rate" value={`${d.returnRate}%`} hint={`${count(d.returns)} returns`} tone={d.returnRate > 10 ? 'alert' : undefined} />
            <StatCard label="Average dispatch" value={d.averageDispatchHours === null ? '—' : `${d.averageDispatchHours} h`} hint="Order placed to shipped" />
            <StatCard label="Products on sale" value={count(d.products.active)} hint={`${count(d.products.outOfStock)} out of stock, ${count(d.products.inReview)} in review`} to={`/products?sellerId=${sellerId}`} />
            <StatCard label="Low-stock variants" value={count(d.products.lowStockVariants)} tone={d.products.lowStockVariants ? 'alert' : undefined} />
          </div>
          {d.topProducts.length > 0 && (
            <table className="table-base mt-4">
              <caption className="text-left text-small font-medium text-brown">Top products</caption>
              <thead><tr><th scope="col">Product</th><th scope="col">Units</th><th scope="col">Sales</th></tr></thead>
              <tbody>{d.topProducts.map((t) => <tr key={t.productId ?? t.title}><th scope="row" className="font-normal">{t.productId ? <Link to={`/products/${t.productId}`} className="text-pink underline underline-offset-4">{t.title}</Link> : t.title}</th><td>{count(t.units)}</td><td>{money(t.salesMinor)}</td></tr>)}</tbody>
            </table>
          )}
        </>
      )}
    </Section>
  );
}

// Who set the seller's district link (sellers.district_source). Only an admin's choice is protected from automatic
// re-linking when the seller edits their address; saving a district here makes it ADMIN.
const DISTRICT_SOURCE = {
  AUTO: "Matched automatically from seller's entry. Saving a district here fixes it.",
  SELLER: 'Chosen by the seller from the district list. Saving a district here fixes it.',
  ADMIN: 'Assigned by admin: the seller editing their address will not change it.',
};

/**
 * The district the storefront lists this seller's products under (Phase 4, "Explore products by district"). It is
 * linked automatically from the district and state the seller typed, or chosen by the seller from the district list
 * (Phase 6); when the typed text does not match the list, a reviewer links it here. Only the seller's state is offered.
 */
function StorefrontDistrict({ seller, canEdit }) {
  const info = seller.district ?? { linked: null, options: [] };
  const [choice, setChoice] = useState(info.linked?.id ?? '');
  const save = useAction((districtId) => request(`/admin/sellers/${seller.id}/district`, { method: 'PUT', body: { districtId } }), {
    success: (_r, districtId) => (districtId ? 'District linked. The storefront lists this seller under it.' : 'District link removed.'),
    invalidate: [['seller', seller.id]],
  });
  const linked = info.linked;
  const changed = (choice || null) !== (linked?.id ?? null);
  return (
    <Section title="Storefront district">
      <p className="text-small">
        {linked
          ? <>Listed under <strong>{linked.name}</strong>{linked.nameHi ? ` (${linked.nameHi})` : ''}, {linked.state?.name}.</>
          : <span className="text-brown-muted">Not linked: this seller&apos;s products do not appear on any district page.</span>}
      </p>
      <p className="mt-1 text-caption text-brown-muted">The seller wrote: {seller.profile.district || '—'}, {seller.profile.state || '—'}</p>
      {DISTRICT_SOURCE[info.source] && <p className="mt-1 text-caption text-brown-muted">{DISTRICT_SOURCE[info.source]}</p>}
      {canEdit && (
        info.options.length ? (
          <div className="mt-3 flex flex-wrap items-end gap-2">
            <div className="min-w-48 flex-1">
              <Field label="District">{(f) => (
                <Select value={choice} onChange={(e) => setChoice(e.target.value)} {...f}>
                  <option value="">Not linked</option>
                  {info.options.map((d) => <option key={d.id} value={d.id}>{d.name}{d.nameHi ? ` · ${d.nameHi}` : ''}</option>)}
                </Select>
              )}</Field>
            </div>
            <Button size="sm" disabled={!changed} loading={save.isPending} onClick={() => save.mutate(choice || null)}>Save district</Button>
          </div>
        ) : <p className="mt-2 text-caption text-brown-muted">No district list for this seller&apos;s state yet.</p>
      )}
      {save.error && <p role="alert" className="mt-2 text-small text-pink-600">{errorText(save.error)}</p>}
    </Section>
  );
}

function History({ events }) {
  return (
    <ol className="space-y-3 text-small">
      {[...events].reverse().map((e) => (
        <li key={e.id} className="border-l-2 border-line pl-3">
          <p className="font-medium text-brown">
            {e.kind === 'STATUS' ? `${APPLICATION_STATUS[e.to] ?? label(e.to)}` : e.kind === 'DOCUMENT' ? `${label(e.documentType ?? 'Document')}: ${label(e.documentStatus)}` : 'Note'}
            {e.visibleToSeller === false && <Badge className="ml-2">Internal</Badge>}
          </p>
          {e.note && <p className="text-ink">{e.note}</p>}
          <p className="text-caption text-brown-muted">{formatDateTime(e.at)}{e.actor ? ` · ${e.actor}` : ''}</p>
        </li>
      ))}
    </ol>
  );
}

/**
 * Client feedback, Phase 6: sign-up asks only for the seller name, mobile number, state and district. This shows those,
 * and the application checklist (the same one that gates submission and approval), so a reviewer sees what is still
 * missing at any stage. Approval rules are unchanged.
 */
function RegistrationAndCompletion({ seller }) {
  const p = seller.profile;
  const c = seller.completion;
  const missing = c.items.filter((i) => !i.done);
  return (
    <Section title="Registration and profile completion">
      <DetailList items={[
        ['Seller name (contact person)', p.contactPerson], ['Mobile', p.contactPhone], ['State', p.state],
        ['District', p.district ? `${p.district}${p.districtId ? ' (from the district list)' : ' (typed by the seller)'}` : null],
      ]} />
      <div className="mt-4 flex items-center gap-3">
        <div className="h-2 flex-1 overflow-hidden rounded-full bg-brown-50" role="progressbar" aria-valuenow={c.percent} aria-valuemin={0} aria-valuemax={100} aria-label="Profile completion">
          <div className="h-full rounded-full bg-leaf" style={{ width: `${c.percent}%` }} />
        </div>
        <span className="text-small font-medium text-brown">{c.percent}% complete</span>
      </div>
      {missing.length === 0 ? (
        <p className="mt-3 text-small text-brown-muted">Every item of the application checklist is complete.</p>
      ) : (
        <>
          <h3 className="mt-3 text-small font-medium text-brown">Still missing</h3>
          <ul className="mt-1 space-y-1 text-small" aria-label="Still missing">
            {missing.map((i) => (
              <li key={i.key}>
                {i.label} <span className="text-brown-muted">{i.required ? '(needed to submit and approve)' : '(optional; needed for payouts)'}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </Section>
  );
}

export default function SellerDetailPage() {
  const { id } = useParams();
  const can = useCan();
  const query = useAdminGet(['seller', id], `/admin/sellers/${id}`);
  const [pending, setPending] = useState(null);
  const [note, setNote] = useState('');
  const act = useAction(({ action, reason }) => request(`/admin/sellers/${id}/${ACTIONS[action].path}`, { method: 'POST', body: reason ? { note: reason } : {} }), {
    success: (_r, a) => ACTIONS[a.action].success,
    invalidate: [['seller', id], 'sellers', 'dashboard'],
    onSuccess: () => setPending(null),
  });
  const addNote = useAction(() => request(`/admin/sellers/${id}/notes`, { method: 'POST', body: { note: note.trim() } }), {
    success: 'Internal note added.', invalidate: [['seller', id]], onSuccess: () => setNote(''),
  });

  if (query.isPending) return <Skeleton className="h-64 rounded-lg" />;
  if (query.isError) return <ErrorState title="We could not load this seller" description={errorText(query.error)} onRetry={() => query.refetch()} />;
  const s = query.data;
  const p = s.profile;
  const status = s.applicationStatus;
  const available = Object.entries(ACTIONS).filter(([, a]) => a.from.includes(status) && can(a.perm));
  const blockers = status === 'UNDER_REVIEW'
    ? [...s.completion.items.filter((i) => i.required && !i.done && i.key !== 'documents').map((i) => i.label), ...s.requirements.filter((r) => r.required && r.reviewStatus !== 'APPROVED').map((r) => `${r.label} approved`)]
    : [];
  const action = pending && ACTIONS[pending];

  return (
    <>
      <p className="mb-3 text-small"><Link to="/sellers" className="text-pink underline underline-offset-4">← Sellers</Link></p>
      <PageHeader title={p.displayName} description={`${sellerTypeLabel(p.sellerType)} · ${[p.district, p.state].filter(Boolean).join(', ')}`}
        actions={available.map(([key, a]) => <Button key={key} variant={a.tone ?? 'primary'} disabled={key === 'approve' && blockers.length > 0} onClick={() => (a.reason ? setPending(key) : act.mutate({ action: key }))} loading={act.isPending && act.variables?.action === key}>{a.label}</Button>)}
      >
        <div className="mt-2 flex flex-wrap gap-2"><StatusBadge status={status} text={APPLICATION_STATUS[status]} />{s.submittedAt && <span className="text-small text-brown-muted">Submitted {formatDateTime(s.submittedAt)}</span>}</div>
      </PageHeader>
      {s.statusReason && <p className="mb-4 rounded-md bg-gold-50 p-3 text-small text-brown">Reason shown to the seller: {s.statusReason}</p>}
      {blockers.length > 0 && can('sellers.approve') && <p className="mb-4 rounded-md border border-line bg-white p-3 text-small text-brown-muted">Approval is blocked until: {blockers.join('; ')}.</p>}

      <div className="grid gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="space-y-5">
          {['APPROVED', 'SUSPENDED'].includes(status) && <Performance sellerId={id} />}
          <RegistrationAndCompletion seller={s} />
          <Documents seller={s} canReview={can('sellers.review')} />
          <Section title="Application">
            <DetailList items={[
              ['Registered name', p.legalName], ['Contact person', p.contactPerson], ['Mobile', p.contactPhone], ['E-mail', p.contactEmail],
              ['Address', [p.addressLine1, p.addressLine2, p.city].filter(Boolean).join(', ')], ['District', p.district], ['State', p.state], ['PIN code', p.pincode],
              ['Members', p.memberCount], ['GSTIN', p.gstin], ['Categories', p.categories?.map((c) => c.name).join(', ')],
            ]} />
            {p.businessDescription && <><h3 className="mt-4 text-small font-medium text-brown">About the business</h3><p className="whitespace-pre-line text-small">{p.businessDescription}</p></>}
            {p.story && <><h3 className="mt-4 text-small font-medium text-brown">Artisan story</h3><p className="whitespace-pre-line text-small">{p.story}</p></>}
          </Section>
        </div>
        <div className="space-y-5">
          <StorefrontDistrict key={s.district?.linked?.id ?? 'none'} seller={s} canEdit={can('sellers.review')} />
          <Section title="Bank details">
            {s.bank ? <DetailList items={[['Bank', s.bank.bankName], ['Account holder', s.bank.accountHolderName], ['Account', s.bank.accountNumberMasked], ['IFSC', s.bank.ifsc], ['Verification', label(s.bank.verificationStatus)]]} /> : <p className="text-small text-brown-muted">Not provided yet.</p>}
          </Section>
          <Section title="Account holders">
            <ul className="space-y-1 text-small">{s.members.map((m) => <li key={m.userId}>{m.fullName} <span className="text-brown-muted">({label(m.role)}{m.isActive ? '' : ', inactive'}) · {m.email ?? m.phone}</span></li>)}</ul>
          </Section>
          {can('sellers.review') && (
            <Section title="Internal note">
              <Field label="Note (never shown to the seller)">{(f) => <Textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} {...f} />}</Field>
              <Button className="mt-2" size="sm" disabled={note.trim().length < 3} loading={addNote.isPending} onClick={() => addNote.mutate()}>Add note</Button>
            </Section>
          )}
          <Section title="History"><History events={s.history} /></Section>
        </div>
      </div>

      <ConfirmDialog
        open={Boolean(action)}
        title={action ? `${action.label}?` : ''}
        message={pending === 'suspend' ? 'Their products leave the storefront and everyone in their team is signed out of the seller portal.' : undefined}
        reasonLabel={action?.reasonLabel}
        minReason={action?.reason === 'optional' ? 0 : action?.min}
        confirmLabel={action?.label}
        tone={action?.tone ?? 'primary'}
        loading={act.isPending}
        onConfirm={(reason) => act.mutate({ action: pending, reason })}
        onCancel={() => setPending(null)}
      />
    </>
  );
}
