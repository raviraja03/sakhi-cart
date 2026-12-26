// OpenAPI fragments for catalogue management (Milestone 2, catalogue phase): public catalogue, seller products, claims and
// stock, and the admin moderation, taxonomy and merchandising endpoints. Field-level rules live in
// src/modules/catalogue/catalogue.schemas.js; docs/CATALOGUE.md explains the workflow.

const json = (schema) => ({ 'application/json': { schema } });
const err = (description) => ({ description, content: json({ $ref: '#/components/schemas/ErrorResponse' }) });
const okBody = (description = 'OK') => ({ description, content: json({ type: 'object', properties: { success: { type: 'boolean' }, data: {}, meta: { $ref: '#/components/schemas/Meta' } } }) });
const SECURED = [{ bearerAuth: [] }];
const param = (name, where = 'path', schema = { type: 'string' }) => ({ name, in: where, required: where === 'path', schema });
const pathParams = (path) => [...path.matchAll(/\{(\w+)\}/g)].map(([, name]) => param(name));

const pub = (summary, path, extra = {}) => ({
  get: {
    tags: ['Catalogue'], summary, parameters: [...pathParams(path), ...(extra.query ?? []).map((q) => param(q, 'query'))],
    responses: { 200: okBody(), 400: err('Invalid parameters'), 404: err('Not found'), ...(extra.responses ?? {}) },
    ...(extra.description && { description: extra.description }),
  },
});

const op = (tag, summary, path, { body = false, multipart = false, created = false } = {}) => ({
  tags: [tag], summary, security: SECURED, parameters: pathParams(path),
  ...(body && { requestBody: { required: true, content: json({ type: 'object' }) } }),
  ...(multipart && { requestBody: { required: true, content: { 'multipart/form-data': { schema: { type: 'object', properties: { file: { type: 'string', format: 'binary' } } } } } } }),
  responses: {
    [created ? 201 : 200]: okBody(), 400: err('Validation error'), 401: err('Not signed in'), 403: err('Not permitted (permission, or seller not active)'),
    404: err('Not found, or belongs to another seller'), 409: err('Not allowed in the current state'), 422: err('Business rule not met'),
    ...(multipart && { 413: err('File too large'), 415: err('File type not accepted') }),
  },
});

const filters = ['q', 'sort', 'page', 'pageSize', 'category', 'subcategory', 'seller', 'craft', 'region', 'district', 'material', 'identity', 'flags', 'tag', 'collection', 'inStock', 'featured', 'minPrice', 'maxPrice'];

export const catalogueTags = [
  { name: 'Seller catalogue', description: 'A seller\'s own products, variants, photographs, provenance claims and stock. Everything is scoped to the seller in the token.' },
  { name: 'Catalogue admin', description: 'Moderation, provenance verification, featured products, collections, categories, crafts, regions and the stock overview.' },
];

const seller = 'Seller catalogue';
const admin = 'Catalogue admin';

export const cataloguePaths = {
  '/catalogue/search': pub('Search and filter products, with facets', '/catalogue/search', {
    query: [...filters, 'facets'],
    description: 'Full-text search (prefix, stemming) with a trigram fallback for misspellings (`matchedBy: fuzzy`, `didYouMean`). Facet counts are disjunctive. Only VERIFIED claims count for `identity`.',
  }),
  '/products/by-ids': pub('Products by id (recently viewed, wishlist)', '/products/by-ids', { query: ['ids'] }),
  '/products/{slug}/related': pub('Related products', '/products/{slug}/related'),
  '/search/suggestions': pub('Search box suggestions', '/search/suggestions', { query: ['q'] }),
  '/categories/{slug}': pub('One category with subcategories and counts', '/categories/{slug}'),
  '/collections': pub('Active collections (homepage=true for the homepage, in order)', '/collections', { query: ['homepage'] }),
  '/collections/{slug}': pub('One collection', '/collections/{slug}'),
  '/crafts': pub('Crafts with product counts', '/crafts'),
  '/crafts/{slug}': pub('One craft with its sellers', '/crafts/{slug}'),
  '/regions': pub('Regions that have products', '/regions'),
  '/regions/{slug}': pub('One region with its crafts and sellers', '/regions/{slug}'),
  '/districts': pub('Active districts with product and seller counts (state=slug, q=text in English or Hindi)', '/districts', {
    query: ['state', 'q'],
    description: 'From the district master (migration 0022). Counts use the storefront visibility rule, so they match the district listing. An unknown state is a 404. Filter products with `district=<id>` on /catalogue/search or /products; an unknown district id is a 404.',
  }),
  '/districts/{state}/{district}': pub('One district by state and district slug, with counts', '/districts/{state}/{district}'),
  '/sellers': pub('Public seller profiles', '/sellers', { query: ['region', 'craft', 'groupType', 'limit'] }),
  '/sellers/{slug}': pub('One public seller profile', '/sellers/{slug}'),

  '/seller/catalogue/options': { get: op(seller, 'Categories, crafts, regions, claim types and limits for the product form', '/seller/catalogue/options') },
  '/seller/products': {
    get: op(seller, 'My products (status, q, page)', '/seller/products'),
    post: op(seller, 'Create a draft product (one variant inline, or `variants`)', '/seller/products', { body: true, created: true }),
  },
  '/seller/products/{id}': {
    get: op(seller, 'My product: variants, stock, photos, claims, checklist and moderation history', '/seller/products/{id}'),
    patch: op(seller, 'Edit details (content edits send a live product back to review)', '/seller/products/{id}', { body: true }),
    delete: op(seller, 'Delete (never ordered or stocked) or archive', '/seller/products/{id}'),
  },
  '/seller/products/{id}/submit': { post: op(seller, 'Submit for review', '/seller/products/{id}/submit') },
  '/seller/products/{id}/withdraw': { post: op(seller, 'Withdraw from review', '/seller/products/{id}/withdraw') },
  '/seller/products/{id}/publish': { post: op(seller, 'Put an approved product on sale', '/seller/products/{id}/publish') },
  '/seller/products/{id}/unpublish': { post: op(seller, 'Take off sale (INACTIVE)', '/seller/products/{id}/unpublish') },
  '/seller/products/{id}/variants': { post: op(seller, 'Add a variant', '/seller/products/{id}/variants', { body: true, created: true }) },
  '/seller/products/{id}/variants/{variantId}': {
    patch: op(seller, 'Edit a variant (price and discount need no review)', '/seller/products/{id}/variants/{variantId}', { body: true }),
    delete: op(seller, 'Remove a variant (switched off if it has history)', '/seller/products/{id}/variants/{variantId}'),
  },
  '/seller/products/{id}/media': { post: op(seller, 'Upload a photograph (JPG, PNG or WebP; re-encoded, metadata removed)', '/seller/products/{id}/media', { multipart: true, created: true }) },
  '/seller/products/{id}/media/order': { put: op(seller, 'Reorder photographs', '/seller/products/{id}/media/order', { body: true }) },
  '/seller/products/{id}/media/{mediaId}': {
    patch: op(seller, 'Alt text or main photograph', '/seller/products/{id}/media/{mediaId}', { body: true }),
    delete: op(seller, 'Remove a photograph', '/seller/products/{id}/media/{mediaId}'),
  },
  '/seller/products/{id}/claims/{type}': {
    put: op(seller, 'State a GI / ODOP / SHG / HANDMADE claim (never sets its status)', '/seller/products/{id}/claims/{type}', { body: true }),
    delete: op(seller, 'Remove a claim (a GI claim only while it is a never-submitted draft)', '/seller/products/{id}/claims/{type}'),
  },
  '/seller/products/{id}/claims/{type}/evidence': { post: op(seller, 'Attach evidence (PDF, JPG or PNG)', '/seller/products/{id}/claims/{type}/evidence', { multipart: true, created: true }) },
  '/seller/products/{id}/claims/{type}/evidence/{evidenceId}': { delete: op(seller, 'Remove evidence', '/seller/products/{id}/claims/{type}/evidence/{evidenceId}') },
  '/seller/products/{id}/claims/{type}/evidence/{evidenceId}/file': { get: op(seller, 'Download my evidence file', '/seller/products/{id}/claims/{type}/evidence/{evidenceId}/file') },
  '/seller/inventory': { get: op(seller, 'Stock per variant (q, lowStock, productId)', '/seller/inventory') },
  '/seller/inventory/alerts': { get: op(seller, 'Low-stock variants and alert notifications', '/seller/inventory/alerts') },
  '/seller/inventory/alerts/read': { post: op(seller, 'Mark stock alerts read', '/seller/inventory/alerts/read') },
  '/seller/inventory/{variantId}': { patch: op(seller, 'Set the low-stock threshold', '/seller/inventory/{variantId}', { body: true }) },
  '/seller/inventory/{variantId}/adjustments': { post: op(seller, 'Stock adjustment (RECEIPT, RETURN, DAMAGE, ADJUSTMENT)', '/seller/inventory/{variantId}/adjustments', { body: true, created: true }) },
  '/seller/inventory/{variantId}/movements': { get: op(seller, 'Stock movement history', '/seller/inventory/{variantId}/movements') },

  '/admin/products': { get: op(admin, 'Products for moderation (status, q, sellerId, claims=PENDING, featured)', '/admin/products') },
  '/admin/products/{id}': { get: op(admin, 'Product with internal history', '/admin/products/{id}') },
  '/admin/products/{id}/approve': { post: op(admin, 'Approve (products.approve)', '/admin/products/{id}/approve', { body: true }) },
  '/admin/products/{id}/reject': { post: op(admin, 'Reject or take down, with a reason', '/admin/products/{id}/reject', { body: true }) },
  '/admin/products/{id}/notes': { post: op(admin, 'Internal note', '/admin/products/{id}/notes', { body: true }) },
  '/admin/products/{id}/featured': { put: op(admin, 'Feature or unfeature', '/admin/products/{id}/featured', { body: true }) },
  '/admin/products/{id}/claims/{claimId}/verify': { post: op(admin, 'Verify a claim (products.verify_claims; never by the seller\'s own members)', '/admin/products/{id}/claims/{claimId}/verify', { body: true }) },
  '/seller/gi-verifications': { get: op(seller, 'The seller\'s products with the state of their GI tag verification', '/seller/gi-verifications') },
  '/seller/products/{id}/claims/{type}/submit': { post: op(seller, 'Submit a GI claim for review (draft or sent back for corrections)', '/seller/products/{id}/claims/{type}/submit') },
  '/seller/products/{id}/claims/{type}/withdraw': { post: op(seller, 'Withdraw a submitted, sent-back or approved GI claim (kept with its history)', '/seller/products/{id}/claims/{type}/withdraw') },
  '/admin/products/{id}/claims/{claimId}/start-review': { post: op(admin, 'Pick up a submitted GI claim (products.verify_claims)', '/admin/products/{id}/claims/{claimId}/start-review') },
  '/admin/products/{id}/claims/{claimId}/request-correction': { post: op(admin, 'Send a GI claim back to the seller with remarks (products.verify_claims)', '/admin/products/{id}/claims/{claimId}/request-correction', { body: true }) },
  '/admin/gi-verifications': { get: op(admin, 'GI tag verification queue: filter by status (or OPEN), search by product, seller, GI name or number (products.verify_claims)', '/admin/gi-verifications') },
  '/admin/gi-verifications/{claimId}': { get: op(admin, 'One GI verification with its product, seller, documents and history (products.verify_claims)', '/admin/gi-verifications/{claimId}') },
  '/admin/products/{id}/claims/{claimId}/reject': { post: op(admin, 'Reject a claim or withdraw a verification', '/admin/products/{id}/claims/{claimId}/reject', { body: true }) },
  '/admin/products/{id}/claims/{claimId}/document': { get: op(admin, 'Onboarding document linked to a claim (audited)', '/admin/products/{id}/claims/{claimId}/document') },
  '/admin/products/{id}/evidence/{evidenceId}/file': { get: op(admin, 'Download claim evidence (audited)', '/admin/products/{id}/evidence/{evidenceId}/file') },
  '/admin/inventory': { get: op(admin, 'Stock across sellers (lowStock=true for alerts)', '/admin/inventory') },
  '/admin/inventory/{variantId}/movements': { get: op(admin, 'Stock movement history', '/admin/inventory/{variantId}/movements') },
  ...Object.fromEntries(['categories', 'crafts', 'regions'].flatMap((kind) => [
    [`/admin/${kind}`, { get: op(admin, `List ${kind}`, `/admin/${kind}`), post: op(admin, `Create (${kind})`, `/admin/${kind}`, { body: true, created: true }) }],
    [`/admin/${kind}/{id}`, { patch: op(admin, `Edit (${kind})`, `/admin/${kind}/{id}`, { body: true }), delete: op(admin, `Delete when unused (${kind})`, `/admin/${kind}/{id}`) }],
  ])),
  '/admin/collections': { get: op(admin, 'Collections', '/admin/collections'), post: op(admin, 'Create a collection', '/admin/collections', { body: true, created: true }) },
  '/admin/collections/{id}': {
    get: op(admin, 'One collection', '/admin/collections/{id}'),
    patch: op(admin, 'Edit a collection', '/admin/collections/{id}', { body: true }),
    delete: op(admin, 'Delete a collection', '/admin/collections/{id}'),
  },
  '/admin/collections/{id}/products': { put: op(admin, 'Set the products of a manual collection, in order', '/admin/collections/{id}/products', { body: true }) },
};
