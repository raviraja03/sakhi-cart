import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { adminClient } from '../../data/auth/authClient.js';

const req = adminClient.authedRequest;
export const LIST_KEY = ['admin', 'sellers'];
export const detailKey = (id) => ['admin', 'seller', id];

export const useApplications = (filters) =>
  useQuery({
    queryKey: [...LIST_KEY, filters],
    queryFn: () => {
      const q = new URLSearchParams(Object.entries(filters).filter(([, v]) => v !== '' && v != null));
      return req(`/admin/sellers?${q}`, { withMeta: true });
    },
    retry: false,
  });

export const useApplicationDetail = (id) => useQuery({ queryKey: detailKey(id), queryFn: () => req(`/admin/sellers/${id}`), retry: false });

/** Every review action answers with the updated application, which replaces the cached copy. */
export function useReviewAction(id, build) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (arg) => {
      const { path, method = 'POST', body } = build(arg);
      return req(`/admin/sellers/${id}${path}`, { method, body });
    },
    onSuccess: (application) => {
      queryClient.setQueryData(detailKey(id), (old) => ({ ...old, ...application }));
      queryClient.invalidateQueries({ queryKey: LIST_KEY });
    },
  });
}

export const downloadReviewDocument = (sellerId, documentId) => adminClient.download(`/admin/sellers/${sellerId}/documents/${documentId}/file`);
