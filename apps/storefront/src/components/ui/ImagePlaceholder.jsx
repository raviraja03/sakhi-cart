import { ImageIcon } from 'lucide-react';
import { cn } from '../../lib/cn.js';
import { useT } from '../../i18n/useT.js';

const tones = {
  ivory: 'bg-brown-50 text-brown-muted',
  pink: 'bg-pink-50 text-pink',
  green: 'bg-leaf-50 text-leaf',
  gold: 'bg-gold-50 text-brown',
  orange: 'bg-marigold-50 text-marigold-text',
};

/**
 * Neutral stand-in used until real photography is supplied. Not a fake photo —
 * it is deliberately an obvious placeholder. Parent controls the aspect ratio.
 */
export default function ImagePlaceholder({ tone = 'gold', label, className }) {
  const t = useT();
  return (
    <div
      role="img"
      aria-label={label ?? t('common.imagePlaceholder')}
      className={cn('relative grid h-full w-full place-items-center overflow-hidden', tones[tone] ?? tones.gold, className)}
    >
      <span className="motif-dots absolute inset-0 opacity-[0.18]" aria-hidden="true" />
      <ImageIcon className="relative size-8 opacity-60" aria-hidden="true" />
    </div>
  );
}
