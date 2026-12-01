import { useContext } from 'react';
import { ToastContext } from './ToastContext.js';

/** Returns { success, error, info, dismiss }. Each takes (message, { title, duration }). */
export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used inside <ToastProvider>');
  return ctx;
}
