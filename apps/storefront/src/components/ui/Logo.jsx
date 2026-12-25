import logoWide from '../../assets/brand/logo-full.webp';
import logoWideSm from '../../assets/brand/logo-full-sm.webp';
import logoSquare from '../../assets/brand/logo-square.webp';
import logoSquareSm from '../../assets/brand/logo-square-sm.webp';
import { cn } from '../../lib/cn.js';
import { useT } from '../../i18n/useT.js';

/**
 * Official Sakhi Cart artwork. The images are never stretched: only the height
 * is controlled (via className, e.g. "h-14") and the width follows the intrinsic
 * aspect ratio. The lettering is part of the artwork and is not recreated in text.
 *
 *  variant="wide"   — horizontal lock-up (about 3:2): desktop header, footer, About
 *  variant="square" — app-icon version (1:1): mobile header, compact placements
 *
 * Pass `sizes` (the rendered width): without it the browser assumes the full viewport width and downloads the
 * largest file, even for a 48px header logo or one that is hidden by CSS.
 */
const sources = {
  wide: { src: logoWide, srcSet: `${logoWideSm} 640w, ${logoWide} 1200w`, width: 1200, height: 803 },
  square: { src: logoSquare, srcSet: `${logoSquareSm} 160w, ${logoSquare} 512w`, width: 512, height: 512 },
};

export default function Logo({ variant = 'wide', className, sizes, priority = false }) {
  const t = useT();
  const s = sources[variant];
  return (
    <img
      src={s.src}
      srcSet={s.srcSet}
      sizes={sizes}
      width={s.width}
      height={s.height}
      alt={t('nav.brand')}
      decoding="async"
      loading={priority ? 'eager' : 'lazy'}
      fetchPriority={priority ? 'high' : undefined}
      className={cn('w-auto select-none object-contain', className)}
    />
  );
}
