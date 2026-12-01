import { cn } from '../../lib/cn.js';

/** Friendly empty state: no results, empty cart / wishlist, etc. */
export default function EmptyState({ icon: Icon, title, description, action, className }) {
  return (
    <div className={cn('mx-auto flex max-w-md flex-col items-center px-4 py-12 text-center', className)}>
      {Icon && (
        <span className="mb-4 grid size-16 place-items-center rounded-full bg-gold-50 text-brown">
          <Icon className="size-7" aria-hidden="true" />
        </span>
      )}
      <h3 className="text-h3">{title}</h3>
      {description && <p className="mt-2 text-brown-muted">{description}</p>}
      {action && <div className="mt-6 flex flex-wrap justify-center gap-3">{action}</div>}
    </div>
  );
}
