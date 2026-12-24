import { AlertTriangle, RefreshCw } from 'lucide-react';
import { cn } from '../../lib/cn.js';
import Button from './Button.jsx';
import { useT } from '../../i18n/useT.js';

/** Failure state with an optional retry. Never leave users with a silent failure. */
export default function ErrorState({
  title,
  description,
  onRetry,
  className,
}) {
  const t = useT();
  return (
    <div role="alert" className={cn('mx-auto flex max-w-md flex-col items-center px-4 py-12 text-center', className)}>
      <span className="mb-4 grid size-16 place-items-center rounded-full bg-pink-50 text-pink">
        <AlertTriangle className="size-7" aria-hidden="true" />
      </span>
      <h3 className="text-h3">{title ?? t('common.error.title')}</h3>
      <p className="mt-2 text-brown-muted">{description ?? t('common.error.body')}</p>
      {onRetry && (
        <Button className="mt-6" variant="secondary" leftIcon={RefreshCw} onClick={onRetry}>
          {t('common.tryAgain')}
        </Button>
      )}
    </div>
  );
}
