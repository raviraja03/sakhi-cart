import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { authedRequest, customerClient } from '../../data/auth/authClient.js';
import { useAuthStore } from '../auth/authStore.js';
import { keyed } from '../../i18n/keyed.js';

/**
 * The signed-in customer's support requests, in-app notifications and communication choices (live API only; the API
 * checks every request belongs to the person signed in).
 */
export const accountKeys = {
  tickets: ['me', 'support', 'tickets'],
  ticket: (id) => ['me', 'support', 'tickets', id],
  supportOrders: ['me', 'support', 'orders'],
  inbox: (unread) => ['me', 'notifications', { unread }],
  preferences: ['me', 'communication-preferences'],
};

export const TICKET_CATEGORIES = [
  ['GENERAL', 'Something else'], ['ORDER', 'An order'], ['PAYMENT', 'A payment'], ['SHIPPING', 'Delivery'], ['RETURN_REFUND', 'A return or refund'],
  ['PRODUCT', 'A product'], ['SELLER', 'A seller'], ['ACCOUNT', 'My account'],
];
export const TICKET_STATUS = {
  OPEN: ['Open', 'pink'], IN_PROGRESS: ['Being looked at', 'orange'], PENDING_CUSTOMER: ['Waiting for your reply', 'gold'], RESOLVED: ['Solved', 'green'], CLOSED: ['Closed', 'neutral'],
};
export const MAX_FILES = 3;
export const MAX_FILE_BYTES = 5_000_000;
export const ACCEPTED_FILES = '.pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp';

const useSignedIn = () => useAuthStore((s) => s.status === 'authenticated');

/** A message (and its files) as JSON, or as multipart when there are files. */
function body(fields, files) {
  if (!files?.length) return fields;
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) if (v !== undefined && v !== null && v !== '') form.append(k, v);
  for (const f of files) form.append('files', f);
  return form;
}

export const useMyTickets = () => useQuery({ queryKey: accountKeys.tickets, queryFn: () => authedRequest('/me/support/tickets'), enabled: useSignedIn() });
export const useMyTicket = (id) => useQuery({ queryKey: accountKeys.ticket(id), queryFn: () => authedRequest(`/me/support/tickets/${id}`), enabled: useSignedIn() && Boolean(id) });
export const useSupportOrders = () => useQuery({ queryKey: accountKeys.supportOrders, queryFn: () => authedRequest('/me/support/orders'), enabled: useSignedIn() });

export function useCreateTicket() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ files, ...fields }) => authedRequest('/me/support/tickets', { method: 'POST', body: body(fields, files) }),
    onSuccess: (ticket) => {
      qc.setQueryData(accountKeys.ticket(ticket.id), ticket);
      qc.invalidateQueries({ queryKey: accountKeys.tickets });
    },
  });
}

export function useTicketAction(id) {
  const qc = useQueryClient();
  const done = (ticket) => {
    qc.setQueryData(accountKeys.ticket(id), ticket);
    qc.invalidateQueries({ queryKey: accountKeys.tickets });
  };
  return {
    reply: useMutation({ mutationFn: ({ message, files }) => authedRequest(`/me/support/tickets/${id}/messages`, { method: 'POST', body: body({ message }, files) }), onSuccess: done }),
    resolve: useMutation({ mutationFn: () => authedRequest(`/me/support/tickets/${id}/resolve`, { method: 'POST' }), onSuccess: done }),
  };
}

export const downloadAttachment = (id) => customerClient.download(`/me/support/attachments/${id}`);

export const useInbox = ({ unread = false } = {}) =>
  useQuery({ queryKey: accountKeys.inbox(unread), queryFn: () => authedRequest(`/me/notifications?limit=50${unread ? '&unread=true' : ''}`), enabled: useSignedIn() });

export function useMarkRead() {
  const qc = useQueryClient();
  const refresh = () => qc.invalidateQueries({ queryKey: ['me', 'notifications'] });
  return {
    one: useMutation({ mutationFn: (id) => authedRequest(`/me/notifications/${id}/read`, { method: 'POST' }), onSuccess: refresh }),
    all: useMutation({ mutationFn: () => authedRequest('/me/notifications/read-all', { method: 'POST' }), onSuccess: refresh }),
  };
}

export const usePreferences = () => useQuery({ queryKey: accountKeys.preferences, queryFn: () => authedRequest('/me/communication-preferences'), enabled: useSignedIn() });

export function useSavePreferences() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (choices) => authedRequest('/me/communication-preferences', { method: 'PUT', body: choices }),
    onSuccess: (prefs) => qc.setQueryData(accountKeys.preferences, prefs),
  });
}

/** Files the person picked, checked before upload (the API checks them again from their bytes). Returns an error text or ''. */
// Problems are message keys with values; FormField shows them in the visitor's language.
export function checkFiles(files) {
  if (files.length > MAX_FILES) return keyed('support.ticket.tooMany', { max: MAX_FILES });
  const big = files.find((f) => f.size > MAX_FILE_BYTES);
  if (big) return keyed('support.ticket.tooBig', { name: big.name });
  const wrong = files.find((f) => !/\.(pdf|jpe?g|png|webp)$/i.test(f.name));
  if (wrong) return keyed('support.ticket.wrongType', { name: wrong.name });
  return '';
}

