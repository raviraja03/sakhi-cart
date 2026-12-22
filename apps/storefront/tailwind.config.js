import plugin from 'tailwindcss/plugin';
import { colors } from './src/styles/tokens.js';

/**
 * Responsive foundation (docs/IMPLEMENTATION_NOTES.md, "Responsive architecture"):
 *  - coarse:  touch screens (pointer: coarse). Raises tap areas to 44px without changing the mouse/desktop design.
 *  - short:   landscape phones (landscape and at most 540px tall), where sticky bars must stay slim.
 *  - pb-safe-*: bottom padding that is at least the given spacing and never less than the device's safe area
 *             (iPhone home indicator), e.g. pb-safe-3 = max(0.75rem, env(safe-area-inset-bottom)).
 * Variants are plugins (not `screens`) so they do not interfere with the min-width breakpoints.
 */
const responsiveFoundation = plugin(({ addVariant, matchUtilities, theme }) => {
  addVariant('coarse', '@media (pointer: coarse)');
  addVariant('short', '@media (orientation: landscape) and (max-height: 540px)');
  matchUtilities(
    { 'pb-safe': (value) => ({ paddingBottom: `max(${value}, env(safe-area-inset-bottom))` }) },
    { values: theme('spacing') },
  );
});

/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    // Responsive breakpoints (mobile-first). Documented in docs/ARCHITECTURE.md.
    screens: {
      xs: '480px', // large phones
      sm: '640px', // small tablets / landscape phones
      md: '768px', // tablets
      lg: '1024px', // laptops — desktop header + sidebars
      xl: '1280px', // desktops
      '2xl': '1536px', // wide screens
    },
    extend: {
      colors,
      fontFamily: {
        // Poppins for Latin; Devanagari glyphs fall through to Noto Sans Devanagari.
        sans: ['Poppins', '"Noto Sans Devanagari"', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        hindi: ['"Noto Sans Devanagari"', 'Poppins', 'ui-sans-serif', 'sans-serif'],
      },
      // Typography scale. Display and headings are fluid between mobile and desktop.
      fontSize: {
        display: ['clamp(2.25rem, 1.6rem + 3vw, 3.75rem)', { lineHeight: '1.08', letterSpacing: '-0.02em', fontWeight: '600' }],
        h1: ['clamp(1.875rem, 1.5rem + 1.8vw, 2.75rem)', { lineHeight: '1.15', letterSpacing: '-0.015em', fontWeight: '600' }],
        h2: ['clamp(1.5rem, 1.3rem + 1vw, 2.125rem)', { lineHeight: '1.2', letterSpacing: '-0.01em', fontWeight: '600' }],
        h3: ['clamp(1.25rem, 1.15rem + 0.5vw, 1.5rem)', { lineHeight: '1.3', fontWeight: '600' }],
        h4: ['1.125rem', { lineHeight: '1.4', fontWeight: '600' }],
        'body-lg': ['1.125rem', { lineHeight: '1.65' }],
        body: ['1rem', { lineHeight: '1.6' }],
        small: ['0.875rem', { lineHeight: '1.5' }],
        caption: ['0.75rem', { lineHeight: '1.4', letterSpacing: '0.01em' }],
        eyebrow: ['0.75rem', { lineHeight: '1.2', letterSpacing: '0.14em', fontWeight: '600' }],
      },
      // Spacing keeps Tailwind's 4px base unit; these add the section rhythm.
      spacing: {
        section: 'clamp(3rem, 2rem + 4vw, 6rem)',
        'section-sm': 'clamp(2rem, 1.5rem + 2vw, 3.5rem)',
        gutter: 'clamp(1rem, 0.5rem + 2vw, 2rem)',
        18: '4.5rem',
      },
      // Minimum comfortable touch target (WCAG 2.5.5 / platform guidelines): 44 CSS px.
      minHeight: { tap: '2.75rem' },
      minWidth: { tap: '2.75rem' },
      maxWidth: {
        container: '80rem',
        prose: '42rem',
      },
      borderRadius: {
        // Restrained radius scale — no pill-everything.
        sm: '4px',
        DEFAULT: '6px',
        md: '8px',
        lg: '12px',
      },
      boxShadow: {
        card: '0 1px 2px rgba(84, 40, 23, 0.06), 0 1px 3px rgba(84, 40, 23, 0.04)',
        lift: '0 6px 20px -6px rgba(84, 40, 23, 0.18)',
        overlay: '0 20px 50px -12px rgba(84, 40, 23, 0.35)',
      },
      keyframes: {
        'fade-in': { from: { opacity: '0' }, to: { opacity: '1' } },
        'slide-in-left': { from: { transform: 'translateX(-100%)' }, to: { transform: 'translateX(0)' } },
        'slide-in-right': { from: { transform: 'translateX(100%)' }, to: { transform: 'translateX(0)' } },
        'slide-up': { from: { transform: 'translateY(16px)', opacity: '0' }, to: { transform: 'translateY(0)', opacity: '1' } },
        shimmer: { '100%': { transform: 'translateX(100%)' } },
        'progress': { '0%': { transform: 'translateX(-100%)' }, '100%': { transform: 'translateX(100%)' } },
      },
      animation: {
        'fade-in': 'fade-in 180ms ease-out both',
        'slide-in-left': 'slide-in-left 240ms cubic-bezier(0.22, 1, 0.36, 1) both',
        'slide-in-right': 'slide-in-right 240ms cubic-bezier(0.22, 1, 0.36, 1) both',
        'slide-up': 'slide-up 220ms cubic-bezier(0.22, 1, 0.36, 1) both',
        progress: 'progress 1s ease-in-out infinite',
      },
    },
  },
  plugins: [responsiveFoundation],
};
