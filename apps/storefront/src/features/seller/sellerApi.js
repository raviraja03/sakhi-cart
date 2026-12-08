import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { sellerClient } from '../../data/auth/authClient.js';

export const APPLICATION_KEY = ['seller', 'application'];
const req = sellerClient.authedRequest;

export const useApplication = () => useQuery({ queryKey: APPLICATION_KEY, queryFn: () => req('/seller/application'), retry: false });
export const useOptions = () => useQuery({ queryKey: ['seller', 'options'], queryFn: () => sellerClient.publicRequest('/seller-onboarding/options'), staleTime: 10 * 60_000 });

/** A mutation whose successful response is the new application, so every panel updates at once. */
function useApplicationMutation(fn) {
  const queryClient = useQueryClient();
  return useMutation({ mutationFn: fn, onSuccess: (application) => queryClient.setQueryData(APPLICATION_KEY, application) });
}

export const useSaveApplication = (path = '/seller/application') => useApplicationMutation((body) => req(path, { method: 'PATCH', body }));
export const useSaveBank = (path = '/seller/application/bank') => useApplicationMutation((body) => req(path, { method: 'PUT', body }));
export const useSubmitApplication = () => useApplicationMutation(() => req('/seller/application/submit', { method: 'POST' }));
export const useDeleteDocument = () => useApplicationMutation((id) => req(`/seller/application/documents/${id}`, { method: 'DELETE' }));
export const useUploadDocument = () =>
  useApplicationMutation(({ documentType, file }) => {
    const form = new FormData();
    form.append('documentType', documentType);
    form.append('file', file);
    return req('/seller/application/documents', { method: 'POST', body: form });
  });
export const downloadOwnDocument = (id) => sellerClient.download(`/seller/application/documents/${id}/file`);
