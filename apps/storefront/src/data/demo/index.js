// Single entry point for all demo data. Only src/data/api should import from here;
// UI code goes through the (mock) API so that Milestone 2 can swap in real endpoints.
export { categories, crafts, regions } from './reference.js';
export { sellers, groupTypeLabels } from './sellers.js';
export { districts } from './districts.js';
export { products, slugify } from './build.js';
export { sampleReviews } from './reviews.js';
export { allCredits } from './images.js';
export * from './content.js';
export * from './coupons.js';
export * from './siteConfig.js';
export * from './faq.js';
export * from './about.js';
export * from './policies.js';
