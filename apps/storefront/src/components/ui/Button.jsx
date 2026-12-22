import { Loader2 } from 'lucide-react';
import { cn } from '../../lib/cn.js';

const base =
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md font-medium transition-colors ' +
  'disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50';

/**
 * Button / CTA variants.
 *  primary   — brand pink, main action
 *  accent    — marigold with brown text (AA contrast), offers + "Buy Now"
 *  green     — leaf green, trust / seller actions
 *  secondary — pink outline
 *  neutral   — brown outline
 *  ghost     — text-only
 *  link      — inline underlined text link
 */
const variants = {
  primary: 'bg-pink text-white hover:bg-pink-600 active:bg-pink-700',
  accent: 'bg-marigold text-brown hover:bg-marigold-600 hover:text-white active:bg-marigold-600',
  green: 'bg-leaf text-white hover:bg-leaf-600 active:bg-leaf-700',
  secondary: 'border border-pink bg-white text-pink hover:bg-pink-50',
  neutral: 'border border-brown/30 bg-white text-brown hover:bg-brown-50',
  ghost: 'text-brown hover:bg-brown-50',
  link: 'h-auto rounded-sm p-0 text-pink underline underline-offset-4 hover:text-pink-600',
};

// Minimum 44px touch target on md (default) and lg sizes.
const sizes = {
  // Compact on mouse screens; a full 44px tap area on touch screens.
  sm: 'min-h-9 px-3.5 text-small coarse:min-h-tap',
  md: 'min-h-11 px-5 text-body',
  lg: 'min-h-12 px-7 text-body',
};

export default function Button({
  as: Component = 'button',
  variant = 'primary',
  size = 'md',
  loading = false,
  leftIcon: LeftIcon,
  rightIcon: RightIcon,
  fullWidth = false,
  className,
  children,
  disabled,
  type,
  ...props
}) {
  const isButton = Component === 'button';
  const isDisabled = disabled || loading;
  return (
    <Component
      className={cn(base, variants[variant], variant !== 'link' && sizes[size], fullWidth && 'w-full', className)}
      {...(isButton ? { type: type ?? 'button', disabled: isDisabled } : { 'aria-disabled': isDisabled || undefined })}
      aria-busy={loading || undefined}
      {...props}
    >
      {loading ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : LeftIcon && <LeftIcon className="size-4" aria-hidden="true" />}
      {children}
      {!loading && RightIcon && <RightIcon className="size-4" aria-hidden="true" />}
    </Component>
  );
}
