import { useT } from '../../i18n/useT.js';
import { cn } from '../../lib/cn.js';

/** Shimmering placeholder block. Size it with className. */
export function Skeleton({ className }) {
  return <div className={cn('skeleton', className)} aria-hidden="true" />;
}

export function TextSkeleton({ lines = 3, className }) {
  return (
    <div className={cn('space-y-2', className)} aria-hidden="true">
      {Array.from({ length: lines }, (_, i) => (
        <Skeleton key={i} className={cn('h-3.5', i === lines - 1 ? 'w-2/3' : 'w-full')} />
      ))}
    </div>
  );
}

/** Matches the ProductCard footprint to avoid layout shift while loading. */
export function ProductCardSkeleton() {
  const t = useT();
  return (
    <div role="status" aria-label={t('product.loadingProduct')} className="space-y-3">
      <Skeleton className="aspect-[4/5] w-full rounded-lg" />
      <Skeleton className="h-3 w-1/3" />
      <Skeleton className="h-4 w-4/5" />
      <Skeleton className="h-4 w-1/4" />
    </div>
  );
}

export function CategoryCardSkeleton() {
  return <Skeleton className="aspect-[4/5] w-full rounded-lg" />;
}
