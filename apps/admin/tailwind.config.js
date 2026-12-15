import { colors } from './src/styles/tokens.js';

/** Same brand tokens as the storefront (copied in src/styles/tokens.js), with a denser scale for operational screens. */
/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors,
      fontFamily: { sans: ['Poppins', 'ui-sans-serif', 'system-ui', 'sans-serif'] },
      fontSize: {
        h1: ['1.5rem', { lineHeight: '1.25', fontWeight: '600' }],
        h2: ['1.125rem', { lineHeight: '1.35', fontWeight: '600' }],
        body: ['0.9375rem', { lineHeight: '1.55' }],
        small: ['0.8125rem', { lineHeight: '1.45' }],
        caption: ['0.75rem', { lineHeight: '1.4' }],
      },
      borderRadius: { sm: '4px', DEFAULT: '6px', md: '8px', lg: '12px' },
      boxShadow: {
        card: '0 1px 2px rgba(84, 40, 23, 0.06), 0 1px 3px rgba(84, 40, 23, 0.04)',
        overlay: '0 20px 50px -12px rgba(84, 40, 23, 0.35)',
      },
      keyframes: {
        'fade-in': { from: { opacity: '0' }, to: { opacity: '1' } },
        'slide-up': { from: { transform: 'translateY(8px)', opacity: '0' }, to: { transform: 'translateY(0)', opacity: '1' } },
        shimmer: { '100%': { transform: 'translateX(100%)' } },
      },
      animation: { 'fade-in': 'fade-in 160ms ease-out both', 'slide-up': 'slide-up 180ms ease-out both' },
    },
  },
  plugins: [],
};
