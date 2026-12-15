import { useCallback, useMemo, useState } from 'react';
import { CheckCircle2, Info, X, XCircle } from 'lucide-react';
import { ToastContext } from './toastContext.js';

const ICON = { success: CheckCircle2, error: XCircle, info: Info };
const TONE = { success: 'border-leaf/40', error: 'border-pink-600/50', info: 'border-gold/60' };

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const dismiss = useCallback((id) => setToasts((t) => t.filter((x) => x.id !== id)), []);
  const push = useCallback((kind, message, { title, duration = kind === 'error' ? 8000 : 4000 } = {}) => {
    const id = Math.random().toString(36).slice(2);
    setToasts((t) => [...t.slice(-3), { id, kind, message, title }]);
    setTimeout(() => dismiss(id), duration);
  }, [dismiss]);
  const api = useMemo(() => ({
    success: (m, o) => push('success', m, o), error: (m, o) => push('error', m, o), info: (m, o) => push('info', m, o), dismiss,
  }), [push, dismiss]);
  return (
    <ToastContext.Provider value={api}>
      {children}
      <div className="pointer-events-none fixed bottom-4 right-4 z-50 flex w-[min(24rem,calc(100%-2rem))] flex-col gap-2" role="region" aria-label="Notifications">
        {toasts.map((t) => {
          const Icon = ICON[t.kind];
          return (
            <div key={t.id} role={t.kind === 'error' ? 'alert' : 'status'} className={`pointer-events-auto flex animate-slide-up items-start gap-2 rounded-md border-l-4 bg-white p-3 shadow-overlay ${TONE[t.kind]}`}>
              <Icon className="mt-0.5 size-4 shrink-0 text-brown" aria-hidden="true" />
              <div className="flex-1 text-small">{t.title && <p className="font-medium text-brown">{t.title}</p>}<p className="text-ink">{t.message}</p></div>
              <button type="button" onClick={() => dismiss(t.id)} aria-label="Dismiss" className="text-brown-muted hover:text-brown"><X className="size-4" aria-hidden="true" /></button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}
