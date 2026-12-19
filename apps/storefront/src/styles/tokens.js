/**
 * Sakhi Cart design tokens — the single source of truth for brand colour.
 * Consumed by tailwind.config.js and by the style-guide page.
 *
 * Contrast notes (WCAG, against the surface named):
 *  - pink  #C81050 on white       5.8:1  -> AA text + buttons with white text
 *  - leaf  #176B3A on white       6.6:1  -> AA text + buttons with white text
 *  - brown #542817 on ivory      ~11:1   -> headings / body-strong
 *  - marigold #F58220 on white     2.6:1 -> FAILS as text. Use as a fill with brown text
 *                                           (4.8:1) or use `marigold-text` for text (5.0:1 even on marigold-50).
 *  - gold  #F5B51B on white        2.0:1 -> decorative fill only, brown text on top (6.8:1)
 */
export const colors = {
  pink: {
    50: '#FDEEF3',
    100: '#FADCE6',
    200: '#F4B3C9',
    DEFAULT: '#C81050',
    600: '#A80D43',
    700: '#8A0A37',
  },
  leaf: {
    50: '#EAF5EE',
    100: '#D3EADB',
    200: '#A8D4B6',
    DEFAULT: '#176B3A',
    600: '#105229',
    700: '#0C3E1F',
  },
  marigold: {
    50: '#FFF3E6',
    100: '#FFE3C7',
    DEFAULT: '#F58220',
    600: '#D96A0B',
    // Darkened for use as TEXT: 5.4:1 on white, 5.0:1 on the marigold-50 badge fill.
    text: '#A65308',
  },
  gold: {
    50: '#FEF6DD',
    100: '#FCEAB0',
    DEFAULT: '#F5B51B',
    600: '#D99A06',
  },
  brown: {
    50: '#F6EFEA',
    100: '#EADFD7',
    // Secondary text on ivory / white (6.2:1).
    muted: '#7A5646',
    DEFAULT: '#542817',
    700: '#3F1E11',
  },
  ivory: '#FFF9F0',
  // Body text (PRD §4).
  ink: '#292929',
  // Hairlines and borders on ivory / white.
  line: '#E8DDD0',
};

export const brandSwatches = [
  { name: 'Primary Pink', token: 'pink', hex: '#C81050', use: 'Brand, primary actions' },
  { name: 'Leaf Green', token: 'leaf', hex: '#176B3A', use: 'Trust, SHG, supporting actions' },
  { name: 'Marigold Orange', token: 'marigold', hex: '#F58220', use: 'CTA accents, offers' },
  { name: 'Golden Yellow', token: 'gold', hex: '#F5B51B', use: 'Festive accents, badges' },
  { name: 'Deep Brown', token: 'brown', hex: '#542817', use: 'Headings, heritage' },
  { name: 'Warm Ivory', token: 'ivory', hex: '#FFF9F0', use: 'Soft page backgrounds' },
  { name: 'White', token: 'white', hex: '#FFFFFF', use: 'Cards, forms' },
];
