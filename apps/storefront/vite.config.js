import { defineConfig, loadEnv } from 'vite';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { devApiTarget } from '../../scripts/dev-api-target.mjs';

/**
 * Fills the __SITE_URL__ and __ROBOTS__ tokens in index.html from the build environment, so the static
 * (no-JavaScript) metadata always agrees with the run-time metadata in src/lib/seo.js.
 *   VITE_SITE_URL        public origin, e.g. https://demo.example.com
 *   VITE_ALLOW_INDEXING  "true" to allow search engines; anything else keeps the site out of search results
 */
function htmlMeta(env) {
  const siteUrl = (env.VITE_SITE_URL || 'http://localhost:5173').replace(/\/+$/, '');
  const robots = env.VITE_ALLOW_INDEXING === 'true' ? 'index, follow' : 'noindex, nofollow';
  return {
    name: 'sakhi-html-meta',
    transformIndexHtml: (html) => html.replaceAll('__SITE_URL__', siteUrl).replaceAll('__ROBOTS__', robots),
  };
}

/**
 * Where catalogue and checkout data come from, decided at build time so a build contains only one source:
 *  - the real API (src/data/api/liveCatalog.js, liveCheckout.js) when VITE_API_BASE_URL is set;
 *  - the Milestone 1 demo data (demoCatalog.js, demoCheckout.js) otherwise, or with VITE_CATALOGUE_SOURCE=demo.
 * Tests use the demo data unless VITE_CATALOGUE_SOURCE=api is set explicitly.
 */
function dataSources(env, mode) {
  const live = Boolean(env.VITE_API_BASE_URL) && env.VITE_CATALOGUE_SOURCE !== 'demo' && (mode !== 'test' || env.VITE_CATALOGUE_SOURCE === 'api');
  const file = (name) => fileURLToPath(new URL(`./src/data/api/${name}.js`, import.meta.url));
  return {
    '#catalogue-source': file(live ? 'liveCatalog' : 'demoCatalog'),
    '#checkout-source': file(live ? 'liveCheckout' : 'demoCheckout'),
  };
}

// Long-lived vendor chunks: they change rarely, so browsers keep them cached across deployments of app code.
const vendorChunks = [
  ['vendor-react', ['/node_modules/react/', '/node_modules/react-dom/', '/node_modules/scheduler/']],
  ['vendor-router', ['/node_modules/react-router/', '/node_modules/react-router-dom/']],
  ['vendor-query', ['/node_modules/@tanstack/']],
];

const envDir = fileURLToPath(new URL('.', import.meta.url));

export default defineConfig(({ mode }) => ({
  plugins: [react(), htmlMeta(loadEnv(mode, envDir, 'VITE_'))],
  resolve: { alias: dataSources(loadEnv(mode, envDir, 'VITE_'), mode) },
  server: {
    port: 5173,
    // Same-origin API calls in development (set VITE_API_BASE_URL=/api/v1), so the refresh cookie is first-party.
    // Target: VITE_DEV_API_TARGET (environment or .env), else the PORT in apps/api/.env (scripts/dev-api-target.mjs).
    proxy: { '/api': { target: devApiTarget(loadEnv(mode, envDir, 'VITE_')), changeOrigin: false } },
  },
  build: {
    sourcemap: false,
    chunkSizeWarningLimit: 600,
    rollupOptions: {
      output: {
        manualChunks(id) {
          const normalised = id.split('\\').join('/');
          return vendorChunks.find(([, paths]) => paths.some((p) => normalised.includes(p)))?.[0];
        },
      },
    },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/tests/setup.js'],
    globals: true,
    css: false,
    // jsdom start-up is very slow on some Windows machines (antivirus scanning). Running files in a single
    // shared worker loads it once instead of starting several workers that time out.
    fileParallelism: false,
    // Full-page render tests lazy-load many modules; allow for slow machines.
    testTimeout: 60_000,
    hookTimeout: 60_000,
    isolate: false,
  },
}));
