/**
 * Seller catalogue requests (real API). Every call goes through the portal's auth client, which adds the access
 * token and refreshes it once on a 401. The API enforces ownership and permissions; nothing here is a security control.
 */
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { sellerClient } from '../../data/auth/authClient.js';
import { toQuery } from '../../data/api/liveCatalog.js';

const sreq = sellerClient.authedRequest;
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
  gi: ['seller', 'gi'],
};

export const useCatalogueOptions = () => useQuery({ queryKey: sellerKeys.options, queryFn: () => sreq('/seller/catalogue/options'), staleTime: 10 * 60_000 });
export const useSellerProducts = (params) =>
  useQuery({ queryKey: sellerKeys.products(params), queryFn: () => sreq(withQuery('/seller/products', params), { withMeta: true }), placeholderData: keepPreviousData, retry: false });
/** GI tag verification (Phase 5): the seller's products with the state of their GI verification. */
export const useGiOverview = () => useQuery({ queryKey: sellerKeys.gi, queryFn: () => sreq('/seller/gi-verifications'), retry: false });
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
      qc.invalidateQueries({ queryKey: sellerKeys.gi });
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
  submitClaim: (type) => sreq(`/seller/products/${id}/claims/${type}/submit`, { method: 'POST' }),
  withdrawClaim: (type) => sreq(`/seller/products/${id}/claims/${type}/withdraw`, { method: 'POST' }),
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

/** Saves a downloaded private file through a temporary object URL. */
export function saveDownload({ blob, filename }) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
