import { useId } from 'react';
import { cn } from '../../lib/cn.js';

/** Thin line with a centred lotus-diamond cluster. Used under section headings. */
export function OrnamentDivider({ className, tone = 'pink' }) {
  const main = tone === 'gold' ? '#F5B51B' : '#C81050';
  return (
    <svg className={cn('h-4 w-40', className)} viewBox="0 0 160 16" fill="none" aria-hidden="true" focusable="false">
      <path d="M0 8h62M98 8h62" stroke={main} strokeOpacity="0.45" strokeWidth="1" />
      <polygon points="80,1 87,8 80,15 73,8" fill={main} />
      <polygon points="80,5 83,8 80,11 77,8" fill="#FFF9F0" />
      <circle cx="66" cy="8" r="1.8" fill="#F5B51B" />
      <circle cx="94" cy="8" r="1.8" fill="#F5B51B" />
    </svg>
  );
}

/**
 * A row of scallops (temple-arch silhouette) that sits on the edge of a section.
 * Colour comes from `text-*` (currentColor), so it can match the section it leads into.
 */
export function ScallopEdge({ className, flip = false }) {
  const id = useId().replace(/:/g, '');
  return (
    <svg
      className={cn('block h-3.5 w-full', flip && 'rotate-180', className)}
      preserveAspectRatio="none"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <pattern id={`sc-${id}`} width="28" height="14" patternUnits="userSpaceOnUse">
          <path d="M0 14A14 14 0 0 1 28 14Z" fill="currentColor" />
        </pattern>
      </defs>
      <rect width="100%" height="14" fill={`url(#sc-${id})`} />
    </svg>
  );
}

/**
 * Jharokha-style arch frame: children are clipped to the arch.
 * Positioning (relative / absolute) is left to the caller so the two never conflict.
 */
export function ArchFrame({ children, className, ringClassName = 'ring-gold' }) {
  return (
    <div className={cn('overflow-hidden rounded-t-[999px] ring-2 ring-offset-4 ring-offset-ivory', ringClassName, className)}>
      {children}
    </div>
  );
}
