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
import { useT } from '../../i18n/useT.js';

/**
 * My account > Help: the customer's own support requests. A request can be about one of their orders and carry up to
 * three files (photos of a damaged parcel, a receipt). Replies from the support team appear here and are also sent by
 * e-mail; internal notes of the team are never shown.
 */

const accountCrumbs = (t) => [{ to: '/account', label: t('support.yourAccount') }];
const supportCrumbs = (t) => [...accountCrumbs(t), { to: '/account/support', label: t('support.ticket.listTitle') }];

function StatusBadge({ status }) {
  const t = useT();
  const [, tone] = TICKET_STATUS[status] ?? [status, 'neutral'];
  const label = t.or(`support.ticket.status.${status}`, TICKET_STATUS[status]?.[0] ?? status);
  return <Badge tone={tone} size="sm">{label}</Badge>;
}

/** File picker that keeps the chosen files in state and reports problems before anything is sent. */
function FilePicker({ files, onChange, error }) {
  const t = useT();
  return (
    <FormField label={t('support.ticket.attachments')} hint={t('support.ticket.attachmentsHint', { max: MAX_FILES })} error={error}>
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
  const t = useT();
  const tickets = useMyTickets();
  return (
    <div className="container-page max-w-3xl py-10">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <p className="text-brown-muted">{t('support.ticket.intro')}</p>
        <Button as={Link} to="/account/support/new">{t('support.ticket.new')}</Button>
      </div>
      <QueryBoundary query={tickets} errorTitle={t('support.ticket.loadListError')} skeleton={<TextSkeleton lines={4} />}>
        {(list) => (list.length === 0 ? (
          <EmptyState icon={LifeBuoy} title={t('support.ticket.emptyTitle')} description={t('support.ticket.emptyBody')} action={<Button as={Link} to="/account/support/new">{t('support.ticket.ask')}</Button>} />
        ) : (
          <ul className="divide-y divide-line rounded-lg border border-line bg-white shadow-card">
            {list.map((ticket) => (
              <li key={ticket.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2 font-medium text-brown">
                    <Link to={`/account/support/${ticket.id}`} className="hover:text-pink">{ticket.subject}</Link> <StatusBadge status={ticket.status} />
                  </p>
                  <p className="text-small text-brown-muted">
                    {ticket.ticketNumber}{ticket.order && <> · {t('support.ticket.order', { number: ticket.order.orderNumber })}</>} · {t('support.ticket.lastMessage', { when: formatDateTime(ticket.lastMessageAt ?? ticket.createdAt) })}
                  </p>
                </div>
                <Link to={`/account/support/${ticket.id}`} className="text-small font-medium text-pink underline-offset-4 hover:underline">
                  {ticket.awaitingYou ? t('support.ticket.reply') : t('support.ticket.view')}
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
  const t = useT();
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
    create.mutate({ ...form, orderId: form.orderId || undefined, files }, { onSuccess: (created) => navigate(`/account/support/${created.id}`) });
  };
  const ready = form.subject.trim().length >= 4 && form.message.trim().length >= 10;
  return (
    <div className="container-page max-w-2xl py-10">
      <form onSubmit={submit} aria-label={t('support.ticket.formLabel')} className="space-y-5 rounded-lg border border-line bg-white p-5 shadow-card md:p-6">
        <FormProblem>{create.isError ? errorText(create.error) : ''}</FormProblem>
        <FormField label={t('support.ticket.about')} required>
          {(f) => <Select value={form.category} onChange={set('category')} {...f}>{TICKET_CATEGORIES.map(([v, l]) => <option key={v} value={v}>{t.or(`support.ticket.category.${v}`, l)}</option>)}</Select>}
        </FormField>
        <FormField label={t('support.ticket.orderOptional')} hint={t('support.ticket.orderHint')} error={fieldErrors.orderId}>
          {(f) => (
            <Select value={form.orderId} onChange={set('orderId')} disabled={orders.isPending} {...f}>
              <option value="">{t('support.ticket.notOrder')}</option>
              {(orders.data ?? []).map((o) => <option key={o.id} value={o.id}>{o.orderNumber}{o.placedAt ? ` · ${formatDateTime(o.placedAt)}` : ''}</option>)}
            </Select>
          )}
        </FormField>
        <FormField label={t('support.ticket.subject')} required error={fieldErrors.subject}>
          {(f) => <Input value={form.subject} onChange={set('subject')} maxLength={150} {...f} />}
        </FormField>
        <FormField label={t('support.ticket.message')} required hint={t('support.ticket.messageHint')} error={fieldErrors.message}>
          {(f) => <Textarea value={form.message} onChange={set('message')} rows={6} maxLength={5000} {...f} />}
        </FormField>
        <FilePicker files={files} onChange={setFiles} error={fileError || fieldErrors.files} />
        <div className="flex flex-wrap gap-3">
          <Button type="submit" loading={create.isPending} disabled={!ready}>{t('support.ticket.send')}</Button>
          <Button as={Link} to="/account/support" variant="secondary">{t('common.cancel')}</Button>
        </div>
      </form>
    </div>
  );
}

function ReplyForm({ ticketId }) {
  const t = useT();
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
    <form onSubmit={submit} aria-label={t('support.ticket.replyLabel')} className="mt-6 space-y-4 rounded-lg border border-line bg-white p-5 shadow-card">
      <FormProblem>{reply.isError ? errorText(reply.error) : ''}</FormProblem>
      <FormField label={t('support.ticket.yourReply')} required>{(f) => <Textarea value={message} onChange={(e) => setMessage(e.target.value)} rows={4} maxLength={5000} {...f} />}</FormField>
      <FilePicker key={reply.submittedAt} files={files} onChange={setFiles} error={fileError} />
      <Button type="submit" loading={reply.isPending} disabled={message.trim().length < 2}>{t('support.ticket.sendReply')}</Button>
    </form>
  );
}

function TicketThread() {
  const t = useT();
  const { id } = useParams();
  const ticket = useMyTicket(id);
  const { resolve } = useTicketAction(id);
  return (
    <div className="container-page max-w-3xl py-10">
      <QueryBoundary query={ticket} errorTitle={t('support.ticket.loadError')} skeleton={<TextSkeleton lines={6} />}>
        {(ticket) => (
          <>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="flex flex-wrap items-center gap-2 text-h4 text-brown">{ticket.subject} <StatusBadge status={ticket.status} /></p>
                <p className="text-small text-brown-muted">
                  {ticket.ticketNumber} · {t('support.ticket.opened', { when: formatDateTime(ticket.createdAt) })}
                  {ticket.order && <> · <Link to={`/account/orders/${ticket.order.id}`} className="text-pink underline underline-offset-4">{t('support.ticket.order', { number: ticket.order.orderNumber })}</Link></>}
                </p>
              </div>
              {!['RESOLVED', 'CLOSED'].includes(ticket.status) && (
                <Button variant="secondary" size="sm" loading={resolve.isPending} onClick={() => resolve.mutate()}>{t('support.ticket.solved')}</Button>
              )}
            </div>
            <ol className="mt-6 space-y-4" aria-label={t('support.ticket.conversation')}>
              {ticket.messages.map((m) => (
                <li key={m.id} className={m.from === 'YOU' ? 'ml-6 rounded-lg bg-pink-50 p-4 md:ml-16' : 'mr-6 rounded-lg border border-line bg-white p-4 shadow-card md:mr-16'}>
                  <p className="text-caption text-brown-muted"><span className="font-semibold text-brown">{m.author}</span> · {formatDateTime(m.at)}</p>
                  <p className="mt-1.5 whitespace-pre-line text-brown">{m.body}</p>
                  <Attachments list={m.attachments} />
                </li>
              ))}
            </ol>
            {ticket.status === 'CLOSED' ? (
              <p className="mt-6 rounded-lg border border-line bg-white p-5 text-brown-muted">
                {t.rich('support.ticket.closed', { link: (s) => <Link to="/account/support/new" className="text-pink underline underline-offset-4">{s}</Link> })}
              </p>
            ) : (
              <>
                {ticket.status === 'RESOLVED' && <p className="mt-6 text-small text-brown-muted">{t('support.ticket.markedSolved')}</p>}
                <ReplyForm ticketId={ticket.id} />
              </>
            )}
          </>
        )}
      </QueryBoundary>
    </div>
  );
}

export function SupportListPage() {
  const t = useT();
  return (
    <InfoPage noindex eyebrow={t('support.notifications.eyebrow')} title={t('support.ticket.listTitle')} description={t('support.ticket.listDescription')} crumbs={accountCrumbs(t)}>
      {() => <RequireAuth><TicketList /></RequireAuth>}
    </InfoPage>
  );
}

export function NewSupportPage() {
  const t = useT();
  return (
    <InfoPage noindex eyebrow={t('support.ticket.eyebrow')} title={t('support.ticket.newTitle')} description={t('support.ticket.newDescription')} crumbs={supportCrumbs(t)}>
      {() => <RequireAuth><NewTicketForm /></RequireAuth>}
    </InfoPage>
  );
}

export function SupportThreadPage() {
  const t = useT();
  return (
    <InfoPage noindex eyebrow={t('support.ticket.eyebrow')} title={t('support.ticket.threadTitle')} crumbs={supportCrumbs(t)}>
      {() => <RequireAuth><TicketThread /></RequireAuth>}
    </InfoPage>
  );
}
