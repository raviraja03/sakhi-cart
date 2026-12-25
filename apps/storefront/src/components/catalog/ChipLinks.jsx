import { Link } from 'react-router-dom';
import { cn } from '../../lib/cn.js';

/** A row of link chips (subcategories, sibling collections...). `current` highlights the active one. */
export default function ChipLinks({ items, current, label, className }) {
  if (!items?.length) return null;
  return (
    <nav aria-label={label} className={className}>
      <ul className="flex flex-wrap gap-2">
        {items.map((item) => {
          const active = item.key === current;
          return (
            <li key={item.key}>
              <Link
                to={item.to}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'inline-flex min-h-10 items-center gap-1.5 rounded-full border px-4 text-small transition-colors coarse:min-h-tap',
                  active ? 'border-pink bg-pink text-white' : 'border-brown/25 bg-white text-brown hover:border-pink hover:text-pink',
                )}
              >
                {item.label}
                {typeof item.count === 'number' && <span className={cn('text-caption', active ? 'text-white/80' : 'text-brown-muted')}>{item.count}</span>}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
