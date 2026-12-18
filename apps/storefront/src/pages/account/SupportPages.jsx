import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { LifeBuoy, Paperclip } from 'lucide-react';
import { FormProblem } from '../../components/forms/FormParts.jsx';
import InfoPage from '../../components/info/InfoPage.jsx';
import Badge from '../../components/ui/Badge.jsx';
import Button from '../../components/ui/Button.jsx';
import EmptyState from '../../components/ui/EmptyState.jsx';
import FormField from '../../components/ui/FormField.jsx';
import Input from '../../components/ui/Input.jsx';
import QueryBoundary from '../../components/ui/QueryBoundary.jsx';
import Select from '../../components/ui/Select.jsx';
import { TextSkeleton } from '../../components/ui/Skeleton.jsx';
import Textarea from '../../components/ui/Textarea.jsx';
import {
  ACCEPTED_FILES, checkFiles, downloadAttachment, MAX_FILES, TICKET_CATEGORIES, TICKET_STATUS, useCreateTicket, useMyTicket, useMyTickets, useSupportOrders, useTicketAction,
} from '../../features/account/accountApi.js';
import { errorText } from '../../features/auth/helpers.js';
import RequireAuth from '../../features/auth/RequireAuth.jsx';
import { saveDownload } from '../../features/catalogue/catalogueApi.js';
import { formatDateTime } from '../../lib/format.js';

/**
 * My account > Help: the customer's own support requests. A request can be about one of their orders and carry up to
 * three files (photos of a damaged parcel, a receipt). Replies from the support team appear here and are also sent by
 * e-mail; internal notes of the team are never shown.
 */

const crumbs = [{ to: '/account', label: 'Your Account' }];

function StatusBadge({ status }) {
  const [label, tone] = TICKET_STATUS[status] ?? [status, 'neutral'];
  return <Badge tone={tone} size="sm">{label}</Badge>;
}

/** File picker that keeps the chosen files in state and reports problems before anything is sent. */
function FilePicker({ files, onChange, error }) {
  return (
    <FormField label="Attachments (optional)" hint={`Up to ${MAX_FILES} files: PDF, JPEG, PNG or WebP, 5 MB each.`} error={error}>
      {(f) => (
        <div>
          <input
            type="file" multiple accept={ACCEPTED_FILES} {...f}
            onChange={(e) => onChange([...e.target.files])}
            className="block w-full text-small text-brown-muted file:mr-3 file:min-h-10 file:rounded-full file:border file:border-brown/25 file:bg-white file:px-4 file:text-small file:font-medium file:text-brown hover:file:border-pink"
          />
          {files.length > 0 && <p className="mt-1.5 text-caption text-brown-muted">{files.map((x) => x.name).join(', ')}</p>}
        </div>
      )}
    </FormField>
  );
}

function Attachments({ list }) {
  const [problem, setProblem] = useState('');
  if (!list.length) return null;
  return (
    <div className="mt-3">
      <ul className="flex flex-wrap gap-2">
        {list.map((a) => (
          <li key={a.id}>
            <button
              type="button"
              onClick={() => downloadAttachment(a.id).then(saveDownload).catch((e) => setProblem(errorText(e)))}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-brown/25 bg-white px-3 text-small text-brown hover:border-pink hover:text-pink"
            >
              <Paperclip className="size-4" aria-hidden="true" /> {a.fileName}
            </button>
          </li>
        ))}
      </ul>
      {problem && <p role="alert" className="mt-2 text-caption text-pink-600">{problem}</p>}
    </div>
  );
}

function TicketList() {
  const tickets = useMyTickets();
  return (
    <div className="container-page max-w-3xl py-10">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <p className="text-brown-muted">Questions about an order, a delivery or a refund? Write to us here and follow the conversation.</p>
        <Button as={Link} to="/account/support/new">New request</Button>
      </div>
      <QueryBoundary query={tickets} errorTitle="We could not load your requests" skeleton={<TextSkeleton lines={4} />}>
        {(list) => (list.length === 0 ? (
          <EmptyState icon={LifeBuoy} title="No requests yet" description="When you write to us, your requests and our replies appear here." action={<Button as={Link} to="/account/support/new">Ask for help</Button>} />
        ) : (
          <ul className="divide-y divide-line rounded-lg border border-line bg-white shadow-card">
            {list.map((t) => (
              <li key={t.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2 font-medium text-brown">
                    <Link to={`/account/support/${t.id}`} className="hover:text-pink">{t.subject}</Link> <StatusBadge status={t.status} />
                  </p>
                  <p className="text-small text-brown-muted">
                    {t.ticketNumber}{t.order && <> · Order {t.order.orderNumber}</>} · Last message {formatDateTime(t.lastMessageAt ?? t.createdAt)}
                  </p>
                </div>
                <Link to={`/account/support/${t.id}`} className="text-small font-medium text-pink underline-offset-4 hover:underline">
                  {t.awaitingYou ? 'Reply' : 'View'}
                </Link>
              </li>
            ))}
          </ul>
        ))}
      </QueryBoundary>
    </div>
  );
}

function NewTicketForm() {
  const navigate = useNavigate();
  const orders = useSupportOrders();
  const create = useCreateTicket();
  const [params] = useSearchParams();
  const [form, setForm] = useState({ subject: '', category: params.get('order') ? 'ORDER' : 'GENERAL', orderId: params.get('order') ?? '', message: '' });
  const [files, setFiles] = useState([]);
  const [fileError, setFileError] = useState('');
  const set = (name) => (e) => setForm((f) => ({ ...f, [name]: e.target.value }));
  const fieldErrors = create.error?.details ?? {};
  const submit = (e) => {
    e.preventDefault();
    const problem = checkFiles(files);
    setFileError(problem);
    if (problem) return;
    create.mutate({ ...form, orderId: form.orderId || undefined, files }, { onSuccess: (t) => navigate(`/account/support/${t.id}`) });
  };
  const ready = form.subject.trim().length >= 4 && form.message.trim().length >= 10;
  return (
    <div className="container-page max-w-2xl py-10">
      <form onSubmit={submit} aria-label="New support request" className="space-y-5 rounded-lg border border-line bg-white p-5 shadow-card md:p-6">
        <FormProblem>{create.isError ? errorText(create.error) : ''}</FormProblem>
        <FormField label="What is it about?" required>
          {(f) => <Select value={form.category} onChange={set('category')} {...f}>{TICKET_CATEGORIES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select>}
        </FormField>
        <FormField label="Order (optional)" hint="Choose the order this is about, so we can look it up." error={fieldErrors.orderId}>
          {(f) => (
            <Select value={form.orderId} onChange={set('orderId')} disabled={orders.isPending} {...f}>
              <option value="">Not about an order</option>
              {(orders.data ?? []).map((o) => <option key={o.id} value={o.id}>{o.orderNumber}{o.placedAt ? ` · ${formatDateTime(o.placedAt)}` : ''}</option>)}
            </Select>
          )}
        </FormField>
        <FormField label="Subject" required error={fieldErrors.subject}>
          {(f) => <Input value={form.subject} onChange={set('subject')} maxLength={150} {...f} />}
        </FormField>
        <FormField label="Your message" required hint="Tell us what happened. At least 10 characters." error={fieldErrors.message}>
          {(f) => <Textarea value={form.message} onChange={set('message')} rows={6} maxLength={5000} {...f} />}
        </FormField>
        <FilePicker files={files} onChange={setFiles} error={fileError || fieldErrors.files} />
        <div className="flex flex-wrap gap-3">
          <Button type="submit" loading={create.isPending} disabled={!ready}>Send request</Button>
          <Button as={Link} to="/account/support" variant="secondary">Cancel</Button>
        </div>
      </form>
    </div>
  );
}

function ReplyForm({ ticketId }) {
  const { reply } = useTicketAction(ticketId);
  const [message, setMessage] = useState('');
  const [files, setFiles] = useState([]);
  const [fileError, setFileError] = useState('');
  const submit = (e) => {
    e.preventDefault();
    const problem = checkFiles(files);
    setFileError(problem);
    if (problem) return;
    reply.mutate({ message: message.trim(), files }, { onSuccess: () => { setMessage(''); setFiles([]); } });
  };
  return (
    <form onSubmit={submit} aria-label="Reply" className="mt-6 space-y-4 rounded-lg border border-line bg-white p-5 shadow-card">
      <FormProblem>{reply.isError ? errorText(reply.error) : ''}</FormProblem>
      <FormField label="Your reply" required>{(f) => <Textarea value={message} onChange={(e) => setMessage(e.target.value)} rows={4} maxLength={5000} {...f} />}</FormField>
      <FilePicker key={reply.submittedAt} files={files} onChange={setFiles} error={fileError} />
      <Button type="submit" loading={reply.isPending} disabled={message.trim().length < 2}>Send reply</Button>
    </form>
  );
}

function TicketThread() {
  const { id } = useParams();
  const ticket = useMyTicket(id);
  const { resolve } = useTicketAction(id);
  return (
    <div className="container-page max-w-3xl py-10">
      <QueryBoundary query={ticket} errorTitle="We could not load this request" skeleton={<TextSkeleton lines={6} />}>
        {(t) => (
          <>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="flex flex-wrap items-center gap-2 text-h4 text-brown">{t.subject} <StatusBadge status={t.status} /></p>
                <p className="text-small text-brown-muted">
                  {t.ticketNumber} · Opened {formatDateTime(t.createdAt)}
                  {t.order && <> · <Link to={`/account/orders/${t.order.id}`} className="text-pink underline underline-offset-4">Order {t.order.orderNumber}</Link></>}
                </p>
              </div>
              {!['RESOLVED', 'CLOSED'].includes(t.status) && (
                <Button variant="secondary" size="sm" loading={resolve.isPending} onClick={() => resolve.mutate()}>My problem is solved</Button>
              )}
            </div>
            <ol className="mt-6 space-y-4" aria-label="Conversation">
              {t.messages.map((m) => (
                <li key={m.id} className={m.from === 'YOU' ? 'ml-6 rounded-lg bg-pink-50 p-4 md:ml-16' : 'mr-6 rounded-lg border border-line bg-white p-4 shadow-card md:mr-16'}>
                  <p className="text-caption text-brown-muted"><span className="font-semibold text-brown">{m.author}</span> · {formatDateTime(m.at)}</p>
                  <p className="mt-1.5 whitespace-pre-line text-brown">{m.body}</p>
                  <Attachments list={m.attachments} />
                </li>
              ))}
            </ol>
            {t.status === 'CLOSED' ? (
              <p className="mt-6 rounded-lg border border-line bg-white p-5 text-brown-muted">
                This request is closed. <Link to="/account/support/new" className="text-pink underline underline-offset-4">Open a new request</Link> if you need more help.
              </p>
            ) : (
              <>
                {t.status === 'RESOLVED' && <p className="mt-6 text-small text-brown-muted">Marked as solved. Writing again opens the request again.</p>}
                <ReplyForm ticketId={t.id} />
              </>
            )}
          </>
        )}
      </QueryBoundary>
    </div>
  );
}

export function SupportListPage() {
  return (
    <InfoPage noindex eyebrow="Your space" title="Help and support" description="Your requests to the Sakhi Cart team." crumbs={crumbs}>
      {() => <RequireAuth><TicketList /></RequireAuth>}
    </InfoPage>
  );
}

export function NewSupportPage() {
  return (
    <InfoPage noindex eyebrow="Help and support" title="Ask for help" description="Write to the Sakhi Cart team. We reply here and by e-mail." crumbs={[...crumbs, { to: '/account/support', label: 'Help and support' }]}>
      {() => <RequireAuth><NewTicketForm /></RequireAuth>}
    </InfoPage>
  );
}

export function SupportThreadPage() {
  return (
    <InfoPage noindex eyebrow="Help and support" title="Your request" crumbs={[...crumbs, { to: '/account/support', label: 'Help and support' }]}>
      {() => <RequireAuth><TicketThread /></RequireAuth>}
    </InfoPage>
  );
}
