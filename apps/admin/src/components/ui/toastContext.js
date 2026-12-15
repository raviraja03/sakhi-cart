import { createContext, useContext } from 'react';

export const ToastContext = createContext(null);
/** { success, error, info, dismiss }; each takes (message, { title, duration }). */
export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used inside <ToastProvider>');
  return ctx;
}
