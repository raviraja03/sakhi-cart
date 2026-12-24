import { defineConfig, loadEnv } from 'vite';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { devApiTarget } from '../../scripts/dev-api-target.mjs';

/**
 * Admin panel. A separate app from the storefront, so no staff code ships to customers and it can be served from its own
 * host (e.g. admin.sakhicart.in) behind extra protection. In development the API and product photos are proxied, so calls
 * are same-origin and the HttpOnly refresh cookie stays first-party (set VITE_API_BASE_URL=/api/v1, the default).
 * The proxy target is VITE_DEV_API_TARGET (environment or .env), else the PORT in apps/api/.env (scripts/dev-api-target.mjs).
 */
const envDir = fileURLToPath(new URL('.', import.meta.url));

export default defineConfig(({ mode }) => {
  const target = devApiTarget(loadEnv(mode, envDir, 'VITE_'));
  return {
    plugins: [react()],
    // Pre-bundle every dependency up front. Otherwise Vite discovers some mid-run and reloads, which in the shared test
    // worker drops the jest-dom matchers and fails the first run after a new import.
    optimizeDeps: { include: ['react', 'react-dom', 'react-dom/client', 'react-router-dom', '@tanstack/react-query', 'zustand', 'zod', 'react-hook-form', '@hookform/resolvers/zod', 'lucide-react'] },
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
  };
});
