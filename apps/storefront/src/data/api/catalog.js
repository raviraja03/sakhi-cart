/**
 * The storefront catalogue. Pages and hooks import from here; the build decides where the data comes from:
 *  - liveCatalog.js: the real API (PostgreSQL), when VITE_API_BASE_URL is set;
 *  - demoCatalog.js: the Milestone 1 demo data, otherwise (or with VITE_CATALOGUE_SOURCE=demo).
 * The #catalogue-source alias in vite.config.js picks one at build time, so only one of them is bundled.
 * Both export the same functions with the same result shapes, plus catalogueSource ('api' or 'demo').
 */
export * from '#catalogue-source';
