/**
 * Seller and admin catalogue requests (real API). Every call goes through the portal's auth client, which adds the access
 * token and refreshes it once on a 401. The API enforces ownership and permissions; nothing here is a security control.
 */
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { adminClient, sellerClient } from '../../data/auth/authClient.js';
import { toQuery } from '../../data/api/liveCatalog.js';

const sreq = sellerClient.authedRequest;
const areq = adminClient.authedRequest;
const withQuery = (path, params) => {
  const q = toQuery(params ?? {});
  return q ? `${path}?${q}` : path;
};

// ---- Seller ---------------------------------------------------------------------------------------------------------

export const sellerKeys = {
  options: ['seller', 'catalogue', 'options'],
  products: (params) => ['seller', 'products', params ?? {}],
  product: (id) => ['seller', 'product', id],
  inventory: (params) => ['seller', 'inventory', params ?? {}],
  movements: (variantId, page) => ['seller', 'movements', variantId, page],
  alerts: ['seller', 'inventory', 'alerts'],
};

export const useCatalogueOptions = () => useQuery({ queryKey: sellerKeys.options, queryFn: () => sreq('/seller/catalogue/options'), staleTime: 10 * 60_000 });
export const useSellerProducts = (params) =>
  useQuery({ queryKey: sellerKeys.products(params), queryFn: () => sreq(withQuery('/seller/products', params), { withMeta: true }), placeholderData: keepPreviousData, retry: false });
export const useSellerProduct = (id) => useQuery({ queryKey: sellerKeys.product(id), queryFn: () => sreq(`/seller/products/${id}`), enabled: Boolean(id), retry: false });

/** A mutation whose response is the updated product (or { product }): the cached copy is replaced, lists refetch. */
export function useProductMutation(id, fn) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: (data) => {
      const product = data?.product ?? (data?.id === id ? data : null);
      if (product) qc.setQueryData(sellerKeys.product(id), product);
      else qc.invalidateQueries({ queryKey: sellerKeys.product(id) });
      qc.invalidateQueries({ queryKey: ['seller', 'products'] });
      qc.invalidateQueries({ queryKey: ['seller', 'inventory'] });
    },
  });
}

export const createProduct = (body) => sreq('/seller/products', { method: 'POST', body });
export const productActions = (id) => ({
  update: (body) => sreq(`/seller/products/${id}`, { method: 'PATCH', body }),
  remove: () => sreq(`/seller/products/${id}`, { method: 'DELETE' }),
  transition: (action) => sreq(`/seller/products/${id}/${action}`, { method: 'POST' }),
  addVariant: (body) => sreq(`/seller/products/${id}/variants`, { method: 'POST', body }),
  updateVariant: (variantId, body) => sreq(`/seller/products/${id}/variants/${variantId}`, { method: 'PATCH', body }),
  removeVariant: (variantId) => sreq(`/seller/products/${id}/variants/${variantId}`, { method: 'DELETE' }),
  uploadPhoto: (file, altText) => {
    const form = new FormData();
    form.append('altText', altText);
    form.append('file', file);
    return sreq(`/seller/products/${id}/media`, { method: 'POST', body: form });
  },
  updatePhoto: (mediaId, body) => sreq(`/seller/products/${id}/media/${mediaId}`, { method: 'PATCH', body }),
  reorderPhotos: (ids) => sreq(`/seller/products/${id}/media/order`, { method: 'PUT', body: { ids } }),
  removePhoto: (mediaId) => sreq(`/seller/products/${id}/media/${mediaId}`, { method: 'DELETE' }),
  saveClaim: (type, body) => sreq(`/seller/products/${id}/claims/${type}`, { method: 'PUT', body }),
  removeClaim: (type) => sreq(`/seller/products/${id}/claims/${type}`, { method: 'DELETE' }),
  uploadEvidence: (type, file) => {
    const form = new FormData();
    form.append('file', file);
    return sreq(`/seller/products/${id}/claims/${type}/evidence`, { method: 'POST', body: form });
  },
  removeEvidence: (type, evidenceId) => sreq(`/seller/products/${id}/claims/${type}/evidence/${evidenceId}`, { method: 'DELETE' }),
  downloadEvidence: (type, evidenceId) => sellerClient.download(`/seller/products/${id}/claims/${type}/evidence/${evidenceId}/file`),
});

export const useSellerInventory = (params) =>
  useQuery({ queryKey: sellerKeys.inventory(params), queryFn: () => sreq(withQuery('/seller/inventory', params), { withMeta: true }), placeholderData: keepPreviousData, retry: false });
export const useStockAlerts = (enabled = true) => useQuery({ queryKey: sellerKeys.alerts, queryFn: () => sreq('/seller/inventory/alerts'), enabled, retry: false, staleTime: 30_000 });
export const useMovements = (variantId, page = 1) =>
  useQuery({ queryKey: sellerKeys.movements(variantId, page), queryFn: () => sreq(withQuery(`/seller/inventory/${variantId}/movements`, { page }), { withMeta: true }), enabled: Boolean(variantId) });

export function useInventoryMutation(fn) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['seller', 'inventory'] });
      qc.invalidateQueries({ queryKey: ['seller', 'movements'] });
      qc.invalidateQueries({ queryKey: ['seller', 'products'] });
      qc.invalidateQueries({ queryKey: ['seller', 'product'] });
    },
  });
}
export const adjustStock = (variantId, body) => sreq(`/seller/inventory/${variantId}/adjustments`, { method: 'POST', body });
export const setThreshold = (variantId, lowStockThreshold) => sreq(`/seller/inventory/${variantId}`, { method: 'PATCH', body: { lowStockThreshold } });
export const markAlertsRead = () => sreq('/seller/inventory/alerts/read', { method: 'POST' });

// ---- Admin ----------------------------------------------------------------------------------------------------------

export const adminKeys = {
  products: (params) => ['admin', 'products', params ?? {}],
  product: (id) => ['admin', 'product', id],
  taxonomy: (kind) => ['admin', 'taxonomy', kind],
  collections: ['admin', 'collections'],
};

export const useModerationList = (params) =>
  useQuery({ queryKey: adminKeys.products(params), queryFn: () => areq(withQuery('/admin/products', params), { withMeta: true }), placeholderData: keepPreviousData, retry: false });
export const useModerationProduct = (id) => useQuery({ queryKey: adminKeys.product(id), queryFn: () => areq(`/admin/products/${id}`), enabled: Boolean(id), retry: false });

export function useModerationAction(id, fn) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: (data) => {
      if (data?.id === id) qc.setQueryData(adminKeys.product(id), data);
      else qc.invalidateQueries({ queryKey: adminKeys.product(id) });
      qc.invalidateQueries({ queryKey: ['admin', 'products'] });
    },
  });
}
export const moderation = (id) => ({
  approve: (body) => areq(`/admin/products/${id}/approve`, { method: 'POST', body }),
  reject: (reason) => areq(`/admin/products/${id}/reject`, { method: 'POST', body: { reason } }),
  note: (note) => areq(`/admin/products/${id}/notes`, { method: 'POST', body: { note } }),
  feature: (body) => areq(`/admin/products/${id}/featured`, { method: 'PUT', body }),
  verifyClaim: (claimId, note) => areq(`/admin/products/${id}/claims/${claimId}/verify`, { method: 'POST', body: note ? { note } : {} }),
  rejectClaim: (claimId, reason) => areq(`/admin/products/${id}/claims/${claimId}/reject`, { method: 'POST', body: { reason } }),
  downloadEvidence: (evidenceId) => adminClient.download(`/admin/products/${id}/evidence/${evidenceId}/file`),
  downloadClaimDocument: (claimId) => adminClient.download(`/admin/products/${id}/claims/${claimId}/document`),
});

const TAXONOMY_PATH = { category: 'categories', craft: 'crafts', region: 'regions' };
export const useTaxonomy = (kind) => useQuery({ queryKey: adminKeys.taxonomy(kind), queryFn: () => areq(`/admin/${TAXONOMY_PATH[kind]}`), retry: false });
export function useTaxonomyMutation(kind) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body, remove }) => {
      const base = `/admin/${TAXONOMY_PATH[kind]}`;
      if (remove) return areq(`${base}/${id}`, { method: 'DELETE' });
      return id ? areq(`${base}/${id}`, { method: 'PATCH', body }) : areq(base, { method: 'POST', body });
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin', 'taxonomy'] }),
  });
}

export const useCollectionsAdmin = () => useQuery({ queryKey: adminKeys.collections, queryFn: () => areq('/admin/collections'), retry: false });
export function useCollectionMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body, remove, productIds }) => {
      if (remove) return areq(`/admin/collections/${id}`, { method: 'DELETE' });
      if (productIds) return areq(`/admin/collections/${id}/products`, { method: 'PUT', body: { productIds } });
      return id ? areq(`/admin/collections/${id}`, { method: 'PATCH', body }) : areq('/admin/collections', { method: 'POST', body });
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: adminKeys.collections }),
  });
}

/** Saves a downloaded private file through a temporary object URL. */
export function saveDownload({ blob, filename }) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
