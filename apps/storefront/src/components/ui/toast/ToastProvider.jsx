import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import { cn } from '../../../lib/cn.js';
import { ToastContext } from './ToastContext.js';
import { useT } from '../../../i18n/useT.js';

const icons = { success: CheckCircle2, error: AlertCircle, info: Info };
const accents = { success: 'border-l-leaf text-leaf', error: 'border-l-pink text-pink', info: 'border-l-marigold text-marigold-text' };
const MAX_VISIBLE = 3;

function Toast({ toast, onDismiss }) {
  const t = useT();
  const Icon = icons[toast.type];
  useEffect(() => {
    const timer = setTimeout(() => onDismiss(toast.id), toast.duration);
    return () => clearTimeout(timer);
  }, [toast.id, toast.duration, onDismiss]);

  return (
    <div
      // Errors interrupt; success/info are polite.
      role={toast.type === 'error' ? 'alert' : 'status'}
      className={cn(
        'pointer-events-auto flex w-full items-start gap-3 rounded-md border border-line border-l-4 bg-white p-3.5 shadow-lift animate-slide-up',
        accents[toast.type],
      )}
    >
      <Icon className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
      <div className="min-w-0 flex-1 text-ink">
        {toast.title && <p className="text-small font-semibold text-brown">{toast.title}</p>}
        <p className="text-small">{toast.message}</p>
      </div>
      <button
        type="button"
        onClick={() => onDismiss(toast.id)}
        aria-label={t('common.dismissNotification')}
        className="-m-1 grid size-8 shrink-0 place-items-center rounded coarse:-m-2 coarse:size-11 text-brown-muted hover:bg-brown-50"
      >
        <X className="size-4" aria-hidden="true" />
      </button>
    </div>
  );
}

export default function ToastProvider({ children }) {
  const t = useT();
  const [toasts, setToasts] = useState([]);
  const nextId = useRef(0);

  const dismiss = useCallback((id) => setToasts((list) => list.filter((t) => t.id !== id)), []);

  const push = useCallback((type, message, { title, duration = 5000 } = {}) => {
    const id = ++nextId.current;
    setToasts((list) => [...list, { id, type, message, title, duration }].slice(-MAX_VISIBLE));
    return id;
  }, []);

  const api = useMemo(
    () => ({
      success: (m, o) => push('success', m, o),
      error: (m, o) => push('error', m, { duration: 7000, ...o }),
      info: (m, o) => push('info', m, o),
      dismiss,
    }),
    [push, dismiss],
  );

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div
        role="region"
        aria-label={t('common.notifications')}
        className="pointer-events-none fixed inset-x-0 bottom-[var(--bottom-nav-h)] z-[100] mx-auto flex w-full max-w-sm flex-col gap-2 p-4 sm:inset-x-auto sm:bottom-auto sm:right-4 sm:top-4 sm:mx-0"
      >
        {toasts.map((t) => (
          <Toast key={t.id} toast={t} onDismiss={dismiss} />
        ))}
      </div>
    </ToastContext.Provider>
  );
}
