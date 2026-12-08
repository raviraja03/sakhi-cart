import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { FormProblem } from '../../components/forms/FormParts.jsx';
import InfoPage from '../../components/info/InfoPage.jsx';
import Badge from '../../components/ui/Badge.jsx';
import Button from '../../components/ui/Button.jsx';
import ErrorState from '../../components/ui/ErrorState.jsx';
import FormField from '../../components/ui/FormField.jsx';
import Textarea from '../../components/ui/Textarea.jsx';
import { Skeleton } from '../../components/ui/Skeleton.jsx';
import { downloadReviewDocument, useApplicationDetail, useReviewAction } from '../../features/admin/adminApi.js';
import { useAdminAuthStore } from '../../features/auth/authStore.js';
import { errorText } from '../../features/auth/helpers.js';
import RequireAuth from '../../features/auth/RequireAuth.jsx';
import History from '../../features/seller/History.jsx';
import { DOCUMENT_STATUS, PROFILE_FIELD_LABELS as L, SELLER_TYPE_LABELS, STATUS_INFO, downloadBlob } from '../../features/seller/labels.js';

function Section({ id, title, children }) {
  return (
    <section aria-labelledby={id} className="rounded-lg border border-line bg-white p-5 shadow-card md:p-6">
      <h2 id={id} className="text-h3">{title}</h2>
      <div className="mt-4">{children}</div>
    </section>
  );
}

/** A decision that needs a typed reason, with an explicit confirm step. */
function NoteAction({ label, noteLabel, minLength, variant = 'secondary', optional = false, run, pending, disabled }) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  if (!open) return <Button variant={variant} disabled={disabled} onClick={() => setOpen(true)}>{label}</Button>;
  const tooShort = !optional && note.trim().length < minLength;
  return (
    <form
      className="w-full space-y-3 rounded-md border border-line p-4"
      aria-label={label}
      onSubmit={async (e) => {
        e.preventDefault();
        await run(note.trim());
        setOpen(false);
        setNote('');
      }}
    >
      <FormField label={noteLabel} required={!optional} hint={optional ? 'Optional' : `At least ${minLength} characters`}>{(f) => <Textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} {...f} />}</FormField>
      <div className="flex gap-3">
        <Button type="submit" variant={variant} loading={pending} disabled={tooShort}>Confirm: {label.toLowerCase()}</Button>
        <Button type="button" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
      </div>
    </form>
  );
}

function ReviewDocument({ doc, sellerId, canReview, onReview, pending, onProblem }) {
  const [rejecting, setRejecting] = useState(false);
  const [note, setNote] = useState('');
  async function open() {
    try {
      const { blob, filename } = await downloadReviewDocument(sellerId, doc.id);
      downloadBlob(blob, filename);
    } catch (error) {
      onProblem(errorText(error));
    }
  }
  return (
    <li className="p-4 text-small">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span><strong className="text-brown">{doc.documentType.replaceAll('_', ' ')}</strong> · {doc.filename} · {Math.ceil(doc.sizeBytes / 1024)} KB</span>
        <span className="flex flex-wrap items-center gap-3">
          <Badge size="sm" tone={DOCUMENT_STATUS[doc.reviewStatus].tone}>{DOCUMENT_STATUS[doc.reviewStatus].label}</Badge>
          <Button variant="link" onClick={open} aria-label={`Open ${doc.filename}`}>Open file</Button>
        </span>
      </div>
      {doc.reviewNote && <p className="mt-2 text-brown-muted">Note: {doc.reviewNote}</p>}
      {canReview && (
        rejecting ? (
          <form className="mt-3 space-y-3" aria-label={`Reject ${doc.filename}`} onSubmit={async (e) => { e.preventDefault(); await onReview(doc.id, { decision: 'REJECTED', note: note.trim() }); setRejecting(false); setNote(''); }}>
            <FormField label="What is wrong with this document?" required>{(f) => <Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} {...f} />}</FormField>
            <div className="flex gap-3"><Button type="submit" size="sm" loading={pending} disabled={note.trim().length < 5}>Reject document</Button><Button type="button" size="sm" variant="ghost" onClick={() => setRejecting(false)}>Cancel</Button></div>
          </form>
        ) : (
          <div className="mt-3 flex gap-3">
            <Button size="sm" variant="green" loading={pending} onClick={() => onReview(doc.id, { decision: 'APPROVED' })} aria-label={`Approve ${doc.filename}`}>Approve</Button>
            <Button size="sm" variant="neutral" onClick={() => setRejecting(true)} aria-label={`Reject ${doc.filename}`}>Reject</Button>
          </div>
        )
      )}
    </li>
  );
}

function Detail({ id }) {
  const query = useApplicationDetail(id);
  const start = useReviewAction(id, () => ({ path: '/start-review' }));
  const requestInfo = useReviewAction(id, (note) => ({ path: '/request-info', body: { note } }));
  const approve = useReviewAction(id, (note) => ({ path: '/approve', body: note ? { note } : {} }));
  const reject = useReviewAction(id, (note) => ({ path: '/reject', body: { note } }));
  const addNote = useReviewAction(id, (note) => ({ path: '/notes', body: { note } }));
  const reviewDoc = useReviewAction(id, ({ documentId, ...body }) => ({ path: `/documents/${documentId}/review`, body }));
  const suspend = useReviewAction(id, (note) => ({ path: '/suspend', body: note ? { note } : {} }));
  const reinstate = useReviewAction(id, () => ({ path: '/reinstate', body: {} }));
  const [problem, setProblem] = useState('');

  if (query.isPending) return <div className="container-page py-10"><Skeleton className="h-64 rounded-lg" /></div>;
  if (query.isError) return <div className="container-page py-10"><ErrorState title="We could not load this application" description={errorText(query.error)} onRetry={() => query.refetch()} /></div>;

  const a = query.data;
  const p = a.profile;
  const status = a.applicationStatus;
  const underReview = status === 'UNDER_REVIEW';
  const attempt = (mutation) => async (arg) => { setProblem(''); try { await mutation.mutateAsync(arg); } catch (e) { setProblem(errorText(e)); } };
  const incompleteItems = a.completion.items.filter((i) => i.required && !i.done && i.key !== 'documents');
  const pendingDocs = a.requirements.filter((r) => r.required && r.reviewStatus !== 'APPROVED');
  const info = STATUS_INFO[status];

  return (
    <div className="container-page space-y-6 py-10">
      <p><Link to="/admin/sellers" className="text-small text-pink underline underline-offset-4">← All applications</Link></p>
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-h2">{p.displayName}</h2>
        <Badge tone={info?.tone}>{info?.label ?? status}</Badge>
        <span className="text-small text-brown-muted">{SELLER_TYPE_LABELS[p.sellerType]}</span>
      </div>
      <FormProblem>{problem}</FormProblem>
      {a.statusReason && <p className="rounded-md bg-gold-50 p-3 text-small text-brown">Current reason shown to the seller: {a.statusReason}</p>}

      <Section id="decision-title" title="Decision">
        <div className="flex flex-wrap gap-3">
          {status === 'SUBMITTED' && <Button loading={start.isPending} onClick={attempt(start)}>Start review</Button>}
          {(status === 'SUBMITTED' || underReview) && <NoteAction label="Request more information" noteLabel="What does the applicant need to provide?" minLength={10} run={attempt(requestInfo)} pending={requestInfo.isPending} />}
          {underReview && <NoteAction label="Approve" noteLabel="Approval note" optional variant="green" run={attempt(approve)} pending={approve.isPending} />}
          {['SUBMITTED', 'UNDER_REVIEW', 'MORE_INFO_REQUIRED'].includes(status) && <NoteAction label="Reject" noteLabel="Reason for rejection (shown to the applicant)" minLength={10} variant="neutral" run={attempt(reject)} pending={reject.isPending} />}
          {status === 'APPROVED' && <NoteAction label="Suspend seller" noteLabel="Reason (shown to the seller)" optional variant="neutral" run={attempt(suspend)} pending={suspend.isPending} />}
          {status === 'SUSPENDED' && <Button loading={reinstate.isPending} onClick={attempt(reinstate)}>Reinstate seller</Button>}
          {status === 'DRAFT' && <p className="text-small text-brown-muted">This applicant has not submitted yet.</p>}
        </div>
        {underReview && (incompleteItems.length > 0 || pendingDocs.length > 0) && (
          <p className="mt-3 text-small text-brown-muted">Approval is blocked until: {[...incompleteItems.map((i) => i.label), ...pendingDocs.map((r) => `${r.label} is approved`)].join('; ')}.</p>
        )}
        {a.permissionsEnabled && <p role="status" className="mt-3 text-small text-leaf-700">Seller portal enabled: {a.permissionsEnabled.join(', ')}</p>}
      </Section>

      <Section id="docs-title" title="Documents">
        {status === 'SUBMITTED' && <p className="mb-3 text-small text-brown-muted">Start the review to approve or reject documents.</p>}
        {a.documents.length === 0 ? <p className="text-brown-muted">No documents uploaded.</p> : (
          <ul className="divide-y divide-line rounded-md border border-line">
            {a.documents.map((d) => <ReviewDocument key={d.id} doc={d} sellerId={id} canReview={underReview} pending={reviewDoc.isPending} onProblem={setProblem} onReview={(documentId, body) => attempt(reviewDoc)({ documentId, ...body })} />)}
          </ul>
        )}
      </Section>

      <Section id="profile-title" title="Application">
        <dl className="grid gap-x-8 gap-y-3 text-small sm:grid-cols-2">
          {['displayName', 'legalName', 'contactPerson', 'contactPhone', 'contactEmail', 'addressLine1', 'city', 'district', 'state', 'pincode', 'memberCount', 'gstin'].map((k) => (
            <div key={k}><dt className="text-caption text-brown-muted">{L[k]}</dt><dd className="text-brown">{p[k] ?? '—'}</dd></div>
          ))}
          <div className="sm:col-span-2"><dt className="text-caption text-brown-muted">Categories</dt><dd className="text-brown">{p.categories.map((c) => c.name).join(', ') || '—'}</dd></div>
          <div className="sm:col-span-2"><dt className="text-caption text-brown-muted">{L.businessDescription}</dt><dd className="whitespace-pre-line text-brown">{p.businessDescription ?? '—'}</dd></div>
          <div className="sm:col-span-2"><dt className="text-caption text-brown-muted">{L.story}</dt><dd className="whitespace-pre-line text-brown">{p.story ?? '—'}</dd></div>
        </dl>
        <h3 className="mt-6 text-h4">Bank</h3>
        {a.bank ? <p className="mt-1 text-small text-brown">{a.bank.bankName} · {a.bank.accountHolderName} · {a.bank.accountNumberMasked} · IFSC {a.bank.ifsc} · {a.bank.verificationStatus}</p> : <p className="mt-1 text-small text-brown-muted">Not provided.</p>}
        <h3 className="mt-6 text-h4">Account holders</h3>
        <ul className="mt-1 text-small text-brown">{a.members.map((m) => <li key={m.userId}>{m.fullName} ({m.role}) · {m.email ?? m.phone}</li>)}</ul>
      </Section>

      <Section id="notes-title" title="Internal notes">
        <NoteAction label="Add internal note" noteLabel="Note (never shown to the applicant)" minLength={3} run={attempt(addNote)} pending={addNote.isPending} />
      </Section>

      <Section id="history-title" title="History (includes internal notes)"><History events={a.history} /></Section>
    </div>
  );
}

export default function AdminSellerDetailPage() {
  const { id } = useParams();
  return (
    <InfoPage noindex eyebrow="Staff only" title="Review application" description="Check the details and documents, then decide.">
      {() => <RequireAuth useStore={useAdminAuthStore} signInPath="/admin/sign-in"><Detail id={id} /></RequireAuth>}
    </InfoPage>
  );
}
