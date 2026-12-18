/**
 * Seller dashboard requests (real API): home, orders and shipping, returns, earnings, reports and store images.
 * The API decides what each seller and role may see; nothing here is a security control.
 */
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { sellerClient } from '../../data/auth/authClient.js';
import { toQuery } from '../../data/api/http.js';
import { APPLICATION_KEY } from './sellerApi.js';

const sreq = sellerClient.authedRequest;
const withQuery = (path, params) => {
  const q = toQuery(params ?? {});
  return q ? `${path}?${q}` : path;
};
const list = (path, params) => sreq(withQuery(path, params), { withMeta: true });

export const portalKeys = {
  dashboard: ['seller', 'dashboard'],
  inbox: ['seller', 'notifications'],
  orders: (params) => ['seller', 'orders', params ?? {}],
  order: (id) => ['seller', 'order', id],
  returns: (params) => ['seller', 'returns', params ?? {}],
  earnings: ['seller', 'earnings'],
  entries: (params) => ['seller', 'earnings', 'entries', params ?? {}],
  settlements: (params) => ['seller', 'settlements', params ?? {}],
  settlement: (id) => ['seller', 'settlement', id],
  payouts: (params) => ['seller', 'payouts', params ?? {}],
  commissions: ['seller', 'earnings', 'commissions'],
  reports: ['seller', 'reports'],
  report: (key, params) => ['seller', 'report', key, params],
};

const live = { retry: false, placeholderData: keepPreviousData };

export const useDashboard = () => useQuery({ queryKey: portalKeys.dashboard, queryFn: () => sreq('/seller/dashboard'), retry: false, staleTime: 30_000 });

// ---- Orders and shipping ---------------------------------------------------------------------------------------------
export const useSellerOrders = (params) => useQuery({ queryKey: portalKeys.orders(params), queryFn: () => list('/seller/orders', params), ...live });
export const useSellerOrder = (id) => useQuery({ queryKey: portalKeys.order(id), queryFn: () => sreq(`/seller/orders/${id}`), enabled: Boolean(id), retry: false });

/** An order action whose response is the updated order: the page updates at once and the lists refresh. */
export function useOrderAction(id, fn) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: (order) => {
      qc.setQueryData(portalKeys.order(id), order);
      qc.invalidateQueries({ queryKey: ['seller', 'orders'] });
      qc.invalidateQueries({ queryKey: portalKeys.dashboard });
      qc.invalidateQueries({ queryKey: ['seller', 'inventory'] });
    },
  });
}
export const orderActions = (id) => ({
  accept: () => sreq(`/seller/orders/${id}/accept`, { method: 'POST' }),
  pack: () => sreq(`/seller/orders/${id}/pack`, { method: 'POST' }),
  dispatch: (body) => sreq(`/seller/orders/${id}/dispatch`, { method: 'POST', body }),
  updateShipment: (shipmentId, body) => sreq(`/seller/orders/${id}/shipments/${shipmentId}`, { method: 'PATCH', body }),
  cancel: (body) => sreq(`/seller/orders/${id}/cancel`, { method: 'POST', body }),
});

// ---- Returns ---------------------------------------------------------------------------------------------------------
export const useSellerReturns = (params) => useQuery({ queryKey: portalKeys.returns(params), queryFn: () => list('/seller/returns', params), ...live });
export function useReturnAction() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, action, body }) => sreq(`/seller/returns/${id}/${action}`, { method: 'POST', body: body ?? {} }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['seller', 'returns'] });
      qc.invalidateQueries({ queryKey: portalKeys.dashboard });
      qc.invalidateQueries({ queryKey: ['seller', 'order'] });
      qc.invalidateQueries({ queryKey: ['seller', 'inventory'] });
    },
  });
}

// ---- Earnings and payouts --------------------------------------------------------------------------------------------
export const useEarnings = () => useQuery({ queryKey: portalKeys.earnings, queryFn: () => sreq('/seller/earnings'), retry: false });
export const useEarningEntries = (params) => useQuery({ queryKey: portalKeys.entries(params), queryFn: () => list('/seller/earnings/entries', params), ...live });
export const useSettlements = (params) => useQuery({ queryKey: portalKeys.settlements(params), queryFn: () => list('/seller/settlements', params), ...live });
export const useSettlement = (id) => useQuery({ queryKey: portalKeys.settlement(id), queryFn: () => sreq(`/seller/settlements/${id}`), enabled: Boolean(id), retry: false });
export const useCommissions = () => useQuery({ queryKey: portalKeys.commissions, queryFn: () => sreq('/seller/earnings/commissions'), retry: false });
export async function downloadStatement(id, settlementNumber) {
  const file = await sellerClient.download(`/seller/settlements/${id}/statement`);
  return { ...file, filename: `sakhi-cart-statement-${settlementNumber}.csv` };
}
export const usePayouts = (params) => useQuery({ queryKey: portalKeys.payouts(params), queryFn: () => list('/seller/payouts', params), ...live });

// ---- Reports ---------------------------------------------------------------------------------------------------------
export const useReportList = () => useQuery({ queryKey: portalKeys.reports, queryFn: () => sreq('/seller/reports'), retry: false, staleTime: 5 * 60_000 });
export const useReport = (key, params) =>
  useQuery({ queryKey: portalKeys.report(key, params), queryFn: () => sreq(withQuery(`/seller/reports/${key}`, params)), enabled: Boolean(key && params?.from && params?.to), ...live });
export async function downloadReport(key, { from, to }) {
  const file = await sellerClient.download(withQuery(`/seller/reports/${key}`, { from, to, format: 'csv' }));
  return { ...file, filename: `sakhi-cart-${key}-${from}-to-${to}.csv` };
}

// ---- Store images -----------------------------------------------------------------------------------------------------
export function useStoreImage() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ kind, file }) => {
      if (!file) return sreq(`/seller/profile/images/${kind}`, { method: 'DELETE' });
      const form = new FormData();
      form.append('file', file);
      return sreq(`/seller/profile/images/${kind}`, { method: 'POST', body: form });
    },
    onSuccess: (images) => {
      qc.setQueryData(APPLICATION_KEY, (app) => (app ? { ...app, profile: { ...app.profile, ...images } } : app));
      qc.invalidateQueries({ queryKey: portalKeys.dashboard });
    },
  });
}

/** The latest in-app messages for the signed-in seller user (new orders, product decisions, settlements). */
export const useSellerInbox = () => useQuery({ queryKey: portalKeys.inbox, queryFn: () => sreq('/me/notifications?limit=6') });
export function useSellerMarkAllRead() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: () => sreq('/me/notifications/read-all', { method: 'POST' }), onSuccess: () => qc.invalidateQueries({ queryKey: portalKeys.inbox }) });
}
