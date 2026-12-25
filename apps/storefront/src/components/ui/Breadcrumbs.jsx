import { Fragment } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import { cn } from '../../lib/cn.js';
import { useT } from '../../i18n/useT.js';

/** items: [{ label, to? }] — the last item is the current page (no link). */
export default function Breadcrumbs({ items, className }) {
  const t = useT();
  return (
    <nav aria-label={t('common.breadcrumb')} className={className}>
      <ol className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-small coarse:gap-y-6 text-brown-muted">
        {items.map((item, i) => {
          const last = i === items.length - 1;
          return (
            <Fragment key={`${item.label}-${i}`}>
              <li className={cn('min-w-0', last && 'font-medium text-brown')}>
                {last || !item.to ? (
                  <span aria-current={last ? 'page' : undefined} className="block truncate">
                    {item.label}
                  </span>
                ) : (
                  <Link to={item.to} className="rounded-sm underline-offset-4 hover:text-pink hover:underline coarse:-mx-1 coarse:-my-3 coarse:inline-block coarse:px-1 coarse:py-3">
                    {item.label}
                  </Link>
                )}
              </li>
              {!last && (
                <li aria-hidden="true" className="text-brown/40">
                  <ChevronRight className="size-3.5" />
                </li>
              )}
            </Fragment>
          );
        })}
      </ol>
    </nav>
  );
}
