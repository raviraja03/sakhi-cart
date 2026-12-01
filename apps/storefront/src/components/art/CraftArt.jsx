import { useId } from 'react';

/**
 * Generated artwork in the style of Indian craft traditions, used wherever photography will
 * eventually go. These are stylised textile patterns, NOT product photos, so they never pretend
 * to depict an actual item. Palettes use only the approved brand colours (and tints).
 *
 *   <CraftArt pattern="ikat" palette="pink" label="..." className="size-full" />
 */
const PALETTES = {
  pink: { bg: '#FDEEF3', a: '#C81050', b: '#F5B51B', c: '#542817' },
  green: { bg: '#EAF5EE', a: '#176B3A', b: '#F58220', c: '#542817' },
  saffron: { bg: '#FFF3E6', a: '#F58220', b: '#C81050', c: '#542817' },
  gold: { bg: '#FEF6DD', a: '#D99A06', b: '#176B3A', c: '#542817' },
  brown: { bg: '#F6EFEA', a: '#542817', b: '#F5B51B', c: '#C81050' },
  ivory: { bg: '#FFF9F0', a: '#C81050', b: '#176B3A', c: '#F5B51B' },
};

// Each pattern: tile size + a function returning the tile's shapes.
const PATTERNS = {
  blockprint: { w: 22, h: 22, tile: (p) => (
    <>
      <path d="M11 3c5 0 7 5 4 9-2 3-6 4-8 1-2-3 0-10 4-10z" fill={p.a} />
      <circle cx="11" cy="9" r="1.7" fill={p.b} />
      <path d="M11 12v6" stroke={p.c} strokeWidth="0.8" />
      <circle cx="0" cy="0" r="1.2" fill={p.c} /><circle cx="22" cy="0" r="1.2" fill={p.c} />
      <circle cx="0" cy="22" r="1.2" fill={p.c} /><circle cx="22" cy="22" r="1.2" fill={p.c} />
    </>
  ) },
  ikat: { w: 20, h: 20, tile: (p) => (
    <>
      <polygon points="10,1 19,10 10,19 1,10" fill={p.a} />
      <polygon points="10,5 15,10 10,15 5,10" fill={p.bg} />
      <polygon points="10,8 12,10 10,12 8,10" fill={p.b} />
      <path d="M0 10h2M18 10h2M10 0v1.5M10 18.5V20" stroke={p.c} strokeWidth="1" />
    </>
  ) },
  madhubani: { w: 26, h: 26, tile: (p) => (
    <>
      <circle cx="13" cy="13" r="10" fill="none" stroke={p.a} strokeWidth="1.2" />
      <ellipse cx="13" cy="13" rx="6.5" ry="3.2" fill={p.b} stroke={p.c} strokeWidth="0.8" />
      <polygon points="19.5,13 24,9.5 24,16.5" fill={p.b} stroke={p.c} strokeWidth="0.8" />
      <circle cx="9.5" cy="12" r="0.9" fill={p.c} />
      <path d="M0 0l4 4M26 0l-4 4M0 26l4-4M26 26l-4-4" stroke={p.c} strokeWidth="0.8" />
    </>
  ) },
  kantha: { w: 24, h: 12, tile: (p) => (
    <>
      <path d="M0 3c3-3 6 3 9 0s6-3 9 0 4 3 6 0" fill="none" stroke={p.a} strokeWidth="1.1" strokeDasharray="2.6 1.8" strokeLinecap="round" />
      <path d="M0 9c3-3 6 3 9 0s6-3 9 0 4 3 6 0" fill="none" stroke={p.b} strokeWidth="1.1" strokeDasharray="2.6 1.8" strokeLinecap="round" />
    </>
  ) },
  bandhani: { w: 16, h: 16, tile: (p) => (
    <>
      <circle cx="8" cy="8" r="1.5" fill={p.b} />
      {[[8, 3.4], [12.6, 8], [8, 12.6], [3.4, 8]].map(([x, y]) => <circle key={`${x}-${y}`} cx={x} cy={y} r="1.1" fill={p.a} />)}
      <circle cx="0" cy="0" r="1" fill={p.c} /><circle cx="16" cy="0" r="1" fill={p.c} />
      <circle cx="0" cy="16" r="1" fill={p.c} /><circle cx="16" cy="16" r="1" fill={p.c} />
    </>
  ) },
  bluepottery: { w: 26, h: 26, tile: (p) => (
    <>
      {[0, 60, 120, 180, 240, 300].map((deg) => (
        <ellipse key={deg} cx="13" cy="8" rx="2.6" ry="5" fill={p.a} transform={`rotate(${deg} 13 13)`} />
      ))}
      <circle cx="13" cy="13" r="2.4" fill={p.b} />
      <path d="M0 0l3 3M26 0l-3 3M0 26l3-3M26 26l-3-3" stroke={p.c} strokeWidth="0.9" />
    </>
  ) },
  dokra: { w: 20, h: 20, tile: (p) => (
    <>
      <circle cx="10" cy="10" r="8" fill="none" stroke={p.a} strokeWidth="1.1" />
      <circle cx="10" cy="10" r="5" fill="none" stroke={p.c} strokeWidth="0.9" />
      <circle cx="10" cy="10" r="2" fill={p.a} />
      {[[10, 0.5], [19.5, 10], [10, 19.5], [0.5, 10]].map(([x, y]) => <circle key={`${x}-${y}`} cx={x} cy={y} r="1" fill={p.b} />)}
    </>
  ) },
  cane: { w: 16, h: 16, tile: (p) => (
    <>
      <rect x="0.5" y="0.5" width="7" height="3" rx="1" fill={p.a} /><rect x="0.5" y="4.5" width="7" height="3" rx="1" fill={p.b} opacity="0.7" />
      <rect x="8.5" y="0.5" width="3" height="7" rx="1" fill={p.b} opacity="0.7" /><rect x="12.5" y="0.5" width="3" height="7" rx="1" fill={p.a} />
      <rect x="0.5" y="8.5" width="3" height="7" rx="1" fill={p.a} /><rect x="4.5" y="8.5" width="3" height="7" rx="1" fill={p.b} opacity="0.7" />
      <rect x="8.5" y="8.5" width="7" height="3" rx="1" fill={p.b} opacity="0.7" /><rect x="8.5" y="12.5" width="7" height="3" rx="1" fill={p.a} />
    </>
  ) },
  terracotta: { w: 24, h: 16, tile: (p) => (
    <>
      <polyline points="0,6 6,2 12,6 18,2 24,6" fill="none" stroke={p.a} strokeWidth="1.8" strokeLinejoin="round" />
      <polyline points="0,14 6,10 12,14 18,10 24,14" fill="none" stroke={p.c} strokeWidth="1.2" strokeLinejoin="round" />
      <circle cx="6" cy="7.5" r="1" fill={p.b} /><circle cx="18" cy="7.5" r="1" fill={p.b} />
    </>
  ) },
  botanical: { w: 24, h: 24, tile: (p) => (
    <>
      <g transform="rotate(-35 8 8)"><ellipse cx="8" cy="8" rx="2.6" ry="6" fill={p.a} /><path d="M8 2.5v11" stroke={p.bg} strokeWidth="0.7" /></g>
      <g transform="rotate(40 18 18)"><ellipse cx="18" cy="18" rx="2.6" ry="6" fill={p.a} opacity="0.85" /><path d="M18 12.5v11" stroke={p.bg} strokeWidth="0.7" /></g>
      <circle cx="19" cy="5" r="1.4" fill={p.b} /><circle cx="4" cy="19" r="1.4" fill={p.b} />
    </>
  ) },
  chanderi: { w: 16, h: 16, tile: (p) => (
    <>
      <path d="M0 0v16M8 0v16" stroke={p.a} strokeWidth="0.5" opacity="0.5" />
      <polygon points="4,3 6,5 4,7 2,5" fill={p.a} /><polygon points="12,9 14,11 12,13 10,11" fill={p.b} />
    </>
  ) },
  paper: { w: 14, h: 14, tile: (p) => (
    <>
      <path d="M0 0h14M0 0v14" stroke={p.a} strokeWidth="0.4" opacity="0.45" />
      <circle cx="7" cy="7" r="0.9" fill={p.b} />
    </>
  ) },
};

/**
 * `framed` adds an inner border (like a textile selvedge). `decorative` hides it from assistive tech
 * (use when a visible label already names the item).
 */
export default function CraftArt({ pattern = 'blockprint', palette = 'pink', label, decorative = false, framed = true, scale = 1, className }) {
  const uid = useId().replace(/:/g, '');
  const def = PATTERNS[pattern] ?? PATTERNS.blockprint;
  const colors = PALETTES[palette] ?? PALETTES.pink;
  const patternId = `art-${uid}`;
  return (
    <svg
      className={className}
      width="100%"
      height="100%"
      preserveAspectRatio="xMidYMid slice"
      role={decorative ? undefined : 'img'}
      aria-label={decorative ? undefined : label}
      aria-hidden={decorative ? true : undefined}
      focusable="false"
    >
      <defs>
        <pattern id={patternId} width={def.w} height={def.h} patternUnits="userSpaceOnUse" patternTransform={`scale(${scale})`}>
          {def.tile(colors)}
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill={colors.bg} />
      <rect width="100%" height="100%" fill={`url(#${patternId})`} />
      {framed && (
        <>
          <rect x="3%" y="2.4%" width="94%" height="95.2%" fill="none" stroke={colors.c} strokeOpacity="0.35" strokeWidth="1" />
          <rect x="5%" y="4%" width="90%" height="92%" fill="none" stroke={colors.b} strokeOpacity="0.6" strokeWidth="1" strokeDasharray="1 3" />
        </>
      )}
    </svg>
  );
}
