import { cn } from '../../lib/cn.js';

const tones = {
  neutral: 'bg-brown-50 text-brown',
  pink: 'bg-pink-50 text-pink-600',
  green: 'bg-leaf-50 text-leaf',
  orange: 'bg-marigold-50 text-marigold-text',
  gold: 'bg-gold-50 text-brown',
  // Solid variants for use over imagery.
  'solid-pink': 'bg-pink text-white',
  'solid-green': 'bg-leaf text-white',
  'solid-gold': 'bg-gold text-brown',
  'solid-brown': 'bg-brown text-ivory',
};

/** Small label / badge. `icon` is an optional Lucide component. */
export default function Badge({ tone = 'neutral', icon: Icon, size = 'md', className, children }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-sm font-medium leading-none',
        // 12px is the smallest text size used anywhere (readability on phones).
        size === 'sm' ? 'px-1.5 py-1 text-caption' : 'px-2 py-1.5 text-caption',
        tones[tone],
        className,
      )}
    >
      {Icon && <Icon className={size === 'sm' ? 'size-3' : 'size-3.5'} aria-hidden="true" />}
      {children}
    </span>
  );
}
