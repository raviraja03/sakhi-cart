import { cn } from '../../lib/cn.js';
import { useT } from '../../i18n/useT.js';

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
  const t = useT();
  // sm is compact for mouse use only; touch screens always get the 44px target.
  const dim = size === 'sm' ? 'size-9 coarse:size-11' : 'size-11';
  const showCount = typeof count === 'number' && count > 0;
  const shown = count > 99 ? '99+' : count;
  // The badge number is a separate word of the name ("Cart, 2 items"), so the visible text is part of the
  // accessible name (WCAG 2.5.3; axe label-content-name-mismatch flagged "Wishlist (1)").
  return (
    <Component
      aria-label={showCount ? t('common.countLabel', { label, count: t('common.items', { count: count > 99 ? 100 : count }).replace(/\d+/, shown) }) : label}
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
          {shown}
        </span>
      )}
    </Component>
  );
}
