import { FlaskConical } from 'lucide-react';
import { cn } from '../../lib/cn.js';
import { useT } from '../../i18n/useT.js';

/**
 * The standing disclosure for anything that looks like real commerce. It must be impossible to mistake the
 * demo checkout for a live one, so this is used on the cart, checkout and confirmation pages.
 */
export default function DemoNotice({ title, children, className }) {
  const t = useT();
  return (
    <aside aria-label={t('nav.demoNotice.label')} className={cn('flex gap-3 rounded-lg border border-gold bg-gold-50 p-4 text-small text-brown', className)}>
      <FlaskConical className="mt-0.5 size-5 shrink-0 text-marigold-text" aria-hidden="true" />
      <div>
        <p className="font-semibold">{title ?? t('nav.demoNotice.title')}</p>
        <div className="mt-0.5 text-brown-muted">{children}</div>
      </div>
    </aside>
  );
}
