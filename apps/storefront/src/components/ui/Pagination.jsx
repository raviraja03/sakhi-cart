import { ChevronLeft, ChevronRight } from 'lucide-react';
import { cn } from '../../lib/cn.js';
import { pageWindow } from '../../lib/pagination.js';
import { useT } from '../../i18n/useT.js';

const base = 'inline-flex size-10 coarse:size-11 items-center justify-center rounded-md border text-small font-medium transition-colors';

export default function Pagination({ page, pageCount, onChange, className }) {
  const t = useT();
  if (pageCount <= 1) return null;
  return (
    <nav aria-label={t('common.pagination.label')} className={cn('flex flex-wrap items-center justify-center gap-1.5', className)}>
      <button
        type="button"
        aria-label={t('common.pagination.previous')}
        disabled={page <= 1}
        onClick={() => onChange(page - 1)}
        className={cn(base, 'border-brown/25 bg-white text-brown hover:bg-brown-50 disabled:pointer-events-none disabled:opacity-40')}
      >
        <ChevronLeft className="size-4" aria-hidden="true" />
      </button>
      {pageWindow(page, pageCount).map((p, i) =>
        p === '…' ? (
          <span key={`gap-${i}`} aria-hidden="true" className="px-1 text-brown-muted">…</span>
        ) : (
          <button
            key={p}
            type="button"
            aria-label={t('common.pagination.page', { page: p })}
            aria-current={p === page ? 'page' : undefined}
            onClick={() => onChange(p)}
            className={cn(base, p === page ? 'border-pink bg-pink text-white' : 'border-brown/25 bg-white text-brown hover:bg-brown-50')}
          >
            {p}
          </button>
        ),
      )}
      <button
        type="button"
        aria-label={t('common.pagination.next')}
        disabled={page >= pageCount}
        onClick={() => onChange(page + 1)}
        className={cn(base, 'border-brown/25 bg-white text-brown hover:bg-brown-50 disabled:pointer-events-none disabled:opacity-40')}
      >
        <ChevronRight className="size-4" aria-hidden="true" />
      </button>
    </nav>
  );
}
