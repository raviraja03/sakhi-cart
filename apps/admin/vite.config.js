import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * Admin panel. A separate app from the storefront, so no staff code ships to customers and it can be served from its own
 * host (e.g. admin.sakhicart.in) behind extra protection. In development the API and product photos are proxied, so calls
 * are same-origin and the HttpOnly refresh cookie stays first-party (set VITE_API_BASE_URL=/api/v1, the default).
 */
const target = process.env.VITE_DEV_API_TARGET || 'http://localhost:4000';

export default defineConfig({
  plugins: [react()],
  server: { port: 5175, proxy: { '/api': { target }, '/media': { target } } },
  preview: { port: 4175 },
  build: { sourcemap: false, chunkSizeWarningLimit: 700 },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/tests/setup.js'],
    globals: true,
    css: false,
    fileParallelism: false,
    testTimeout: 60_000,
    hookTimeout: 60_000,
    isolate: false,
  },
});
