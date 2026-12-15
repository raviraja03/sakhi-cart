import { useEffect, useId, useRef, useState } from 'react';
import { AlertTriangle, Inbox, X } from 'lucide-react';
import { cn } from '../../lib/format.js';
import { Button, Field, Textarea } from './controls.jsx';

export const Skeleton = ({ className }) => <div className={cn('skeleton', className)} aria-hidden="true" />;

export function TableSkeleton({ rows = 6, columns = 5 }) {
  return (
    <div className="card p-4" role="status" aria-label="Loading">
      <Skeleton className="mb-4 h-5 w-1/3" />
      {Array.from({ length: rows }, (_, r) => (
        <div key={r} className="mb-3 grid gap-3" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
          {Array.from({ length: columns }, (__, c) => <Skeleton key={c} className="h-4" />)}
        </div>
      ))}
    </div>
  );
}

export function EmptyState({ title = 'Nothing here yet', description, action, icon: Icon = Inbox }) {
  return (
    <div className="card flex flex-col items-center px-6 py-12 text-center">
      <Icon className="mb-3 size-8 text-brown-muted" aria-hidden="true" />
      <p className="font-medium text-brown">{title}</p>
      {description && <p className="mt-1 max-w-md text-small text-brown-muted">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ErrorState({ title = 'Something went wrong', description, onRetry }) {
  return (
    <div className="card flex flex-col items-center px-6 py-10 text-center" role="alert">
      <AlertTriangle className="mb-3 size-8 text-pink-600" aria-hidden="true" />
      <p className="font-medium text-brown">{title}</p>
      {description && <p className="mt-1 max-w-md text-small text-brown-muted">{description}</p>}
      {onRetry && <Button className="mt-4" variant="neutral" size="sm" onClick={onRetry}>Try again</Button>}
    </div>
  );
}

/** Native <dialog>: focus trap, Escape and backdrop come from the browser. */
export function Modal({ open, onClose, title, children, footer, size = 'md' }) {
  const ref = useRef(null);
  const titleId = useId(); // unique: dialogs can be open on top of each other
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onCancel={(e) => { e.preventDefault(); onClose(); }}
      aria-labelledby={titleId}
      className={cn('w-[calc(100%-2rem)] rounded-lg p-0 shadow-overlay', { sm: 'max-w-md', md: 'max-w-xl', lg: 'max-w-3xl' }[size])}
    >
      {open && (
        <div className="animate-slide-up">
          <div className="flex items-center justify-between border-b border-line px-5 py-3">
            <h2 id={titleId} className="text-h2">{title}</h2>
            <button type="button" onClick={onClose} className="rounded p-1 text-brown hover:bg-brown-50" aria-label="Close"><X className="size-5" aria-hidden="true" /></button>
          </div>
          <div className="max-h-[70vh] overflow-y-auto px-5 py-4">{children}</div>
          {footer && <div className="border-t border-line px-5 py-3">{footer}</div>}
        </div>
      )}
    </dialog>
  );
}

/**
 * Asks before an action. With `reasonLabel`, a reason is required (at least `minReason` characters) and passed to onConfirm.
 */
export function ConfirmDialog({ open, title, message, confirmLabel = 'Confirm', tone = 'primary', reasonLabel, minReason = 5, loading, onConfirm, onCancel }) {
  const [reason, setReason] = useState('');
  const needsReason = Boolean(reasonLabel);
  const ok = !needsReason || reason.trim().length >= minReason;
  return (
    <Modal
      open={open}
      onClose={() => { setReason(''); onCancel(); }}
      title={title}
      size="sm"
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={() => { setReason(''); onCancel(); }}>Cancel</Button>
          <Button variant={tone} disabled={!ok} loading={loading} onClick={() => onConfirm(reason.trim())}>{confirmLabel}</Button>
        </div>
      }
    >
      {message && <p className="text-small text-ink">{message}</p>}
      {needsReason && (
        <Field label={reasonLabel} className="mt-3" hint={minReason > 0 ? `At least ${minReason} characters.` : 'Optional'}>
          {(f) => <Textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} {...f} />}
        </Field>
      )}
    </Modal>
  );
}
