import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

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

// Long-lived vendor chunks: they change rarely, so browsers keep them cached across deployments of app code.
const vendorChunks = [
  ['vendor-react', ['/node_modules/react/', '/node_modules/react-dom/', '/node_modules/scheduler/']],
  ['vendor-router', ['/node_modules/react-router/', '/node_modules/react-router-dom/']],
  ['vendor-query', ['/node_modules/@tanstack/']],
];

export default defineConfig(({ mode }) => ({
  plugins: [react(), htmlMeta(loadEnv(mode, process.cwd(), 'VITE_'))],
  server: {
    port: 5173,
    // Same-origin API calls in development (set VITE_API_BASE_URL=/api/v1), so the refresh cookie is first-party.
    proxy: { '/api': { target: process.env.VITE_DEV_API_TARGET || 'http://localhost:4000', changeOrigin: false } },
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
