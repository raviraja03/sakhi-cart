import { useEffect, useId, useRef } from 'react';
import { X } from 'lucide-react';
import { cn } from '../../lib/cn.js';
import IconButton from './IconButton.jsx';

const panelStyles = {
  center: {
    wrap: 'items-center justify-center p-4',
    panel: 'max-h-[90dvh] w-full rounded-lg animate-slide-up',
  },
  left: { wrap: 'justify-start', panel: 'h-full w-[min(88vw,380px)] animate-slide-in-left' },
  right: { wrap: 'justify-end', panel: 'h-full w-[min(92vw,440px)] animate-slide-in-right' },
  bottom: { wrap: 'items-end justify-center', panel: 'max-h-[88dvh] w-full rounded-t-lg animate-slide-up' },
};

const sizes = { sm: 'max-w-sm', md: 'max-w-lg', lg: 'max-w-2xl' };

/**
 * Accessible dialog base for Modal and Drawer, built on the native <dialog>
 * element: focus is trapped, Escape closes, and focus returns to the trigger.
 */
export default function Overlay({ open, onClose, side = 'center', size = 'md', title, children, footer, className }) {
  const ref = useRef(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return undefined;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
    if (open) document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = '';
    };
  }, [open]);

  const style = panelStyles[side];

  return (
    <dialog
      ref={ref}
      aria-labelledby={title ? titleId : undefined}
      onClose={onClose}
      // Click on the backdrop area (the dialog element itself) dismisses.
      onClick={(e) => e.target === e.currentTarget && onClose()}
      className={cn('m-0 h-full max-h-none w-full max-w-none bg-transparent p-0 open:flex', style.wrap)}
    >
      {open && (
        <div
          className={cn(
            'flex flex-col overflow-hidden bg-white text-ink shadow-overlay',
            style.panel,
            side === 'center' && sizes[size],
            className,
          )}
        >
          <div className="flex shrink-0 items-center justify-between gap-4 border-b border-line px-5 py-3">
            <h2 id={titleId} className="text-h4">
              {title}
            </h2>
            <IconButton icon={X} label="Close" size="sm" onClick={onClose} />
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
          {footer && <div className="shrink-0 border-t border-line bg-ivory px-5 py-3">{footer}</div>}
        </div>
      )}
    </dialog>
  );
}
