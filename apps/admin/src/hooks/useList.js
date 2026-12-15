import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { errorText, request } from '../lib/api.js';
import { useToast } from '../components/ui/toastContext.js';

/**
 * Filter state kept in the URL (shareable, survives reload, Back works). `defaults` fixes the keys; values are strings.
 * Changing any filter other than `page` resets the page to 1.
 */
export function useUrlFilters(defaults) {
  const [params, setParams] = useSearchParams();
  const values = Object.fromEntries(Object.entries(defaults).map(([k, d]) => [k, params.get(k) ?? d]));
  /** set('status', 'X') or set({ status: '', view: 'returns' }) to change several filters in one navigation. */
  const set = (keyOrChanges, value) => {
    const changes = typeof keyOrChanges === 'string' ? { [keyOrChanges]: value } : keyOrChanges;
    const next = new URLSearchParams(params);
    for (const [key, v] of Object.entries(changes)) {
      if (v === '' || v === null || v === undefined || v === defaults[key]) next.delete(key);
      else next.set(key, String(v));
    }
    if (!('page' in changes)) next.delete('page');
    setParams(next, { replace: true });
  };
  return [values, set];
}

/** A paginated admin list: GET path?query, resolved as { data, meta }. */
export function useAdminList(key, path, query, options = {}) {
  return useQuery({
    queryKey: [...[].concat(key), query],
    queryFn: () => request(path, { query, withMeta: true }),
    placeholderData: keepPreviousData,
    retry: false,
    ...options,
  });
}

export function useAdminGet(key, path, options = {}) {
  return useQuery({ queryKey: [].concat(key), queryFn: () => request(path), retry: false, ...options });
}

/**
 * A mutation that shows a toast and refreshes the listed query keys. `fn(arg)` does the request.
 * success: message or (result) => message.
 */
export function useAction(fn, { success, invalidate = [], onSuccess } = {}) {
  const toast = useToast();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: (result, arg) => {
      for (const k of invalidate) qc.invalidateQueries({ queryKey: [].concat(k) });
      const message = typeof success === 'function' ? success(result, arg) : success;
      if (message) toast.success(message);
      onSuccess?.(result, arg);
    },
    onError: (error) => { if (error.code !== 'VALIDATION_ERROR') toast.error(errorText(error)); },
  });
}
