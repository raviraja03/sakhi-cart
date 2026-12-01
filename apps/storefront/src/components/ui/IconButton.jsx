import { cn } from '../../lib/cn.js';

/**
 * Icon-only button/link. `label` is required for accessibility.
 * `count` renders a small badge (cart / wishlist counts).
 */
export default function IconButton({
  as: Component = 'button',
  icon: Icon,
  label,
  count,
  size = 'md',
  className,
  type,
  ...props
}) {
  const dim = size === 'sm' ? 'size-9' : 'size-11';
  const showCount = typeof count === 'number' && count > 0;
  return (
    <Component
      aria-label={showCount ? `${label} (${count})` : label}
      title={label}
      className={cn(
        'relative inline-flex shrink-0 items-center justify-center rounded-md text-brown transition-colors hover:bg-brown-50',
        dim,
        className,
      )}
      {...(Component === 'button' ? { type: type ?? 'button' } : {})}
      {...props}
    >
      <Icon className="size-[22px]" aria-hidden="true" />
      {showCount && (
        <span
          aria-hidden="true"
          className="absolute right-0.5 top-0.5 grid min-w-[18px] place-items-center rounded-full bg-pink px-1 text-[11px] font-semibold leading-[18px] text-white"
        >
          {count > 99 ? '99+' : count}
        </span>
      )}
    </Component>
  );
}
