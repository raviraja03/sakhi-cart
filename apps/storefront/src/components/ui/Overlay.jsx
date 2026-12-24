import { useEffect, useId, useRef } from 'react';
import { X } from 'lucide-react';
import { cn } from '../../lib/cn.js';
import IconButton from './IconButton.jsx';
import { useT } from '../../i18n/useT.js';

const panelStyles = {
  center: {
    wrap: 'items-center justify-center p-4',
    panel: 'max-h-[90dvh] w-full rounded-lg animate-slide-up',
  },
  // Edge panels stay clear of notches and the home indicator (the page uses viewport-fit=cover).
  left: { wrap: 'justify-start', panel: 'h-full w-[min(88vw,380px)] animate-slide-in-left pl-[env(safe-area-inset-left)] pt-[env(safe-area-inset-top)]' },
  right: { wrap: 'justify-end', panel: 'h-full w-[min(92vw,440px)] animate-slide-in-right pr-[env(safe-area-inset-right)] pt-[env(safe-area-inset-top)]' },
  bottom: { wrap: 'items-end justify-center', panel: 'max-h-[88dvh] w-full rounded-t-lg animate-slide-up' },
};

const sizes = { sm: 'max-w-sm', md: 'max-w-lg', lg: 'max-w-2xl' };

/**
 * Accessible dialog base for Modal and Drawer, built on the native <dialog>
 * element: focus is trapped, Escape closes, and focus returns to the trigger.
 */
export default function Overlay({ open, onClose, side = 'center', size = 'md', title, children, footer, className }) {
  const t = useT();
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
            <IconButton icon={X} label={t('common.close')} size="sm" onClick={onClose} />
          </div>
          <div className={cn('min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pt-4', side !== 'center' && !footer ? 'pb-safe-4' : 'pb-4')}>{children}</div>
          {footer && <div className={cn('shrink-0 border-t border-line bg-ivory px-5 pt-3', side === 'center' ? 'pb-3' : 'pb-safe-3')}>{footer}</div>}
        </div>
      )}
    </dialog>
  );
}
