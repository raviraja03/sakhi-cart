import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { cn } from '../../lib/cn.js';
import { OrnamentDivider } from '../art/Ornaments.jsx';

/** Consistent section heading: eyebrow, title, ornament, optional intro and "view all" link. */
export default function SectionHeading({ eyebrow, title, description, action, align = 'left', tone = 'light', id, className }) {
  const centered = align === 'center';
  const dark = tone === 'dark';
  return (
    <div className={cn('mb-8 flex flex-col gap-4 md:mb-10 md:flex-row md:items-end md:justify-between', centered && 'items-center text-center md:flex-col md:items-center', className)}>
      <div className={cn('max-w-2xl', centered && 'mx-auto')}>
        {eyebrow && <p className={cn('mb-2 text-eyebrow uppercase', dark ? 'text-gold' : 'text-pink')}>{eyebrow}</p>}
        <h2 id={id} className={cn('text-h1', dark && 'text-ivory')}>{title}</h2>
        <OrnamentDivider tone={dark ? 'gold' : 'pink'} className={cn('mt-3', centered && 'mx-auto')} />
        {description && <p className={cn('mt-4 text-body-lg', dark ? 'text-ivory/80' : 'text-brown-muted')}>{description}</p>}
      </div>
      {action && (
        <Link
          to={action.to}
          className={cn(
            'group inline-flex shrink-0 items-center gap-1.5 rounded text-small font-medium underline-offset-4 hover:underline',
            dark ? 'text-gold' : 'text-pink',
          )}
        >
          {action.label}
          <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
        </Link>
      )}
    </div>
  );
}
