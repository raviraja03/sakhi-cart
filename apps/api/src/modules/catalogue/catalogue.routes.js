import multer from 'multer';
import { Router } from 'express';
import { env } from '../../config/env.js';
import { requirePermission, requireSeller } from '../../middleware/authorize.js';
import { createRateLimiter } from '../../middleware/security.js';
import { validate } from '../../middleware/validate.js';
import { ApiError } from '../../utils/ApiError.js';
import { created, ok, okPaginated } from '../../utils/response.js';
import * as s from './catalogue.schemas.js';
import * as claims from './claims.service.js';
import * as collections from './collections.service.js';
import * as districts from './districts.service.js';
import * as gi from './giVerification.service.js';
import * as inventory from './inventory.service.js';
import * as moderation from './moderation.service.js';
import * as pub from './public.service.js';
import { searchProducts, suggestions } from './search.service.js';
import * as seller from './sellerProducts.service.js';
import * as taxonomy from './taxonomy.service.js';

const paged = (req, res, { items, total, ...meta }) =>
  okPaginated(req, res, items, { page: req.valid.query.page, pageSize: req.valid.query.pageSize, total }, meta);

// ---- Uploads ------------------------------------------------------------------------------------------------------------

function uploadOne(maxBytes, fields) {
  const receive = multer({ storage: multer.memoryStorage(), limits: { fileSize: maxBytes, files: 1, fields, fieldSize: 1024, parts: fields + 2 } }).single('file');
  return (req, res, next) =>
    receive(req, res, (error) => {
      if (!error) return req.file ? next() : next(ApiError.validation({ file: 'Choose a file to upload.' }));
      if (error.code === 'LIMIT_FILE_SIZE') return next(new ApiError(413, 'FILE_TOO_LARGE', `The file is too large. The limit is ${Math.floor(maxBytes / 1_000_000)} MB.`));
      if (error instanceof multer.MulterError) return next(ApiError.badRequest('The upload could not be read. Send one file in the "file" field.'));
      return next(error);
    });
}
const imageUpload = uploadOne(env.media.maxUploadBytes, 2);
const evidenceUpload = uploadOne(env.storage.maxUploadBytes, 1);
const uploadLimiter = createRateLimiter({ windowMs: 60 * 60_000, limit: env.isTest ? 100_000 : 120, keyGenerator: (req) => req.auth.userId });

/** Streams a private file. Never inline: the browser downloads it, and sniffing is switched off. */
function sendPrivateFile(res, { doc, stream }) {
  res.setHeader('Content-Type', doc.mimeType);
  res.setHeader('Content-Length', doc.sizeBytes);
  res.setHeader('Content-Disposition', `attachment; filename="evidence.${doc.detectedType}"; filename*=UTF-8''${encodeURIComponent(doc.originalFilename)}`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'no-store');
  stream.on('error', () => res.destroy());
  stream.pipe(res);
}

// ---- Public catalogue ------------------------------------------------------------------------------------------------

export const publicCatalogueRouter = Router();
const cache = (seconds) => (_req, res, next) => {
  res.setHeader('Cache-Control', `public, max-age=${seconds}`);
  next();
};

// TRD 12: search is rate limited per IP, separately from the global limit (search queries are the costliest public reads).
const searchLimiter = createRateLimiter({ windowMs: 60_000, limit: env.isTest ? 100_000 : env.http.searchRateLimitMax });

// Plain paginated list (data = items). The storefront's listing pages use /catalogue/search, which adds facets.
publicCatalogueRouter.get('/products', searchLimiter, validate({ query: s.publicProductsQuery }), cache(30), async (req, res) => {
  const { handmade, facets: _facets, ...filters } = req.valid.query;
  if (handmade) filters.identity = [...(filters.identity ?? []), 'handmade'];
  const result = await searchProducts({ ...filters, facets: false });
  okPaginated(req, res, result.items, { page: result.page, pageSize: result.pageSize, total: result.total }, { matchedBy: result.matchedBy, didYouMean: result.didYouMean });
});
publicCatalogueRouter.get('/catalogue/search', searchLimiter, validate({ query: s.publicProductsQuery }), cache(30), async (req, res) => {
  const { handmade, facets, ...filters } = req.valid.query;
  if (handmade) filters.identity = [...(filters.identity ?? []), 'handmade'];
  ok(req, res, await searchProducts({ ...filters, facets: facets ?? true }));
});
publicCatalogueRouter.get('/products/by-ids', validate({ query: s.byIdsQuery }), cache(30), async (req, res) => ok(req, res, await pub.productsByIds(req.valid.query.ids)));
publicCatalogueRouter.get('/products/:slug', validate({ params: s.slugParams }), cache(30), async (req, res) => ok(req, res, await pub.getProductBySlug(req.valid.params.slug)));
publicCatalogueRouter.get('/products/:slug/related', validate({ params: s.slugParams }), cache(60), async (req, res) => ok(req, res, await pub.relatedProducts(req.valid.params.slug)));
publicCatalogueRouter.get('/search/suggestions', searchLimiter, validate({ query: s.suggestionsQuery }), cache(60), async (req, res) => ok(req, res, await suggestions(req.valid.query.q)));
publicCatalogueRouter.get('/catalogue/stats', cache(300), async (req, res) => ok(req, res, await pub.storefrontStats()));
publicCatalogueRouter.get('/catalogue/image-credits', cache(300), async (req, res) => ok(req, res, await pub.imageCredits()));
publicCatalogueRouter.get('/categories', cache(60), async (req, res) => ok(req, res, await pub.listCategories()));
publicCatalogueRouter.get('/categories/:slug', validate({ params: s.slugParams }), cache(60), async (req, res) => ok(req, res, await pub.getCategory(req.valid.params.slug)));
publicCatalogueRouter.get('/collections', validate({ query: s.collectionsQuery }), cache(60), async (req, res) => ok(req, res, await pub.listCollections(req.valid.query)));
publicCatalogueRouter.get('/collections/:slug', validate({ params: s.slugParams }), cache(60), async (req, res) => ok(req, res, await pub.getCollection(req.valid.params.slug)));
publicCatalogueRouter.get('/crafts', cache(60), async (req, res) => ok(req, res, await pub.listCrafts()));
publicCatalogueRouter.get('/crafts/:slug', validate({ params: s.slugParams }), cache(60), async (req, res) => ok(req, res, await pub.getCraft(req.valid.params.slug)));
publicCatalogueRouter.get('/regions', cache(60), async (req, res) => ok(req, res, await pub.listRegions()));
publicCatalogueRouter.get('/regions/:slug', validate({ params: s.slugParams }), cache(60), async (req, res) => ok(req, res, await pub.getRegion(req.valid.params.slug)));
publicCatalogueRouter.get('/districts', searchLimiter, validate({ query: s.districtsQuery }), cache(60), async (req, res) => ok(req, res, await districts.listDistricts(req.valid.query)));
publicCatalogueRouter.get('/districts/:state/:district', validate({ params: s.districtParams }), cache(60), async (req, res) =>
  ok(req, res, await districts.getDistrict(req.valid.params.state, req.valid.params.district)));
publicCatalogueRouter.get('/sellers', validate({ query: s.sellersQuery }), cache(60), async (req, res) => ok(req, res, await pub.listSellers(req.valid.query)));
publicCatalogueRouter.get('/sellers/:slug', validate({ params: s.slugParams }), cache(60), async (req, res) => ok(req, res, await pub.getSeller(req.valid.params.slug)));

// ---- Seller portal (mounted inside the seller router, after authentication) ---------------------------------------------

export const sellerCatalogueRouter = Router();
const products = requireSeller({ permission: 'seller_products.manage' });
const stock = requireSeller({ permission: 'seller_inventory.manage' });
const sid = (req) => req.seller.id;

sellerCatalogueRouter.get('/seller/catalogue/options', products, async (req, res) => ok(req, res, await seller.catalogueOptions()));
sellerCatalogueRouter.get('/seller/products', products, validate({ query: s.listOwnProductsQuery }), async (req, res) => paged(req, res, await seller.listProducts(sid(req), req.valid.query)));
sellerCatalogueRouter.post('/seller/products', products, validate({ body: s.createProductBody }), async (req, res) => created(req, res, await seller.createProduct(req, sid(req), req.valid.body)));
sellerCatalogueRouter.get('/seller/products/:id', products, validate({ params: s.idParams }), async (req, res) => ok(req, res, await seller.getProduct(sid(req), req.valid.params.id)));
sellerCatalogueRouter.patch('/seller/products/:id', products, validate({ params: s.idParams, body: s.updateProductBody }), async (req, res) =>
  ok(req, res, await seller.updateProduct(req, sid(req), req.valid.params.id, req.valid.body)));
sellerCatalogueRouter.delete('/seller/products/:id', products, validate({ params: s.idParams }), async (req, res) => ok(req, res, await seller.deleteProduct(req, sid(req), req.valid.params.id)));
for (const action of ['submit', 'withdraw', 'publish', 'unpublish']) {
  sellerCatalogueRouter.post(`/seller/products/:id/${action}`, products, validate({ params: s.idParams }), async (req, res) =>
    ok(req, res, await seller.transition(req, sid(req), req.valid.params.id, action)));
}

sellerCatalogueRouter.post('/seller/products/:id/variants', products, validate({ params: s.idParams, body: s.variantBody }), async (req, res) =>
  created(req, res, await seller.addVariant(req, sid(req), req.valid.params.id, req.valid.body)));
sellerCatalogueRouter.patch('/seller/products/:id/variants/:variantId', products, validate({ params: s.variantParams, body: s.updateVariantBody }), async (req, res) =>
  ok(req, res, await seller.updateVariant(req, sid(req), req.valid.params.id, req.valid.params.variantId, req.valid.body)));
sellerCatalogueRouter.delete('/seller/products/:id/variants/:variantId', products, validate({ params: s.variantParams }), async (req, res) =>
  ok(req, res, await seller.removeVariant(req, sid(req), req.valid.params.id, req.valid.params.variantId)));

sellerCatalogueRouter.post('/seller/products/:id/media', products, uploadLimiter, imageUpload, validate({ params: s.idParams, body: s.mediaUploadBody }), async (req, res) =>
  created(req, res, await seller.uploadMedia(req, sid(req), req.valid.params.id, req.file, req.valid.body)));
sellerCatalogueRouter.put('/seller/products/:id/media/order', products, validate({ params: s.idParams, body: s.reorderMediaBody }), async (req, res) =>
  ok(req, res, await seller.reorderMedia(req, sid(req), req.valid.params.id, req.valid.body.ids)));
sellerCatalogueRouter.patch('/seller/products/:id/media/:mediaId', products, validate({ params: s.mediaParams, body: s.updateMediaBody }), async (req, res) =>
  ok(req, res, await seller.updateMedia(req, sid(req), req.valid.params.id, req.valid.params.mediaId, req.valid.body)));
sellerCatalogueRouter.delete('/seller/products/:id/media/:mediaId', products, validate({ params: s.mediaParams }), async (req, res) =>
  ok(req, res, await seller.deleteMedia(req, sid(req), req.valid.params.id, req.valid.params.mediaId)));

sellerCatalogueRouter.put('/seller/products/:id/claims/:type', products, validate({ params: s.claimParams, body: s.claimBody }), async (req, res) =>
  ok(req, res, await claims.upsertClaim(req, sid(req), req.valid.params.id, req.valid.params.type, req.valid.body)));
sellerCatalogueRouter.delete('/seller/products/:id/claims/:type', products, validate({ params: s.claimParams }), async (req, res) =>
  ok(req, res, await claims.deleteClaim(req, sid(req), req.valid.params.id, req.valid.params.type)));
// GI tag verification (Phase 5): the seller's overview, and submitting or withdrawing a claim for review.
sellerCatalogueRouter.get('/seller/gi-verifications', products, async (req, res) => ok(req, res, await gi.sellerGiOverview(sid(req))));
sellerCatalogueRouter.post('/seller/products/:id/claims/:type/submit', products, validate({ params: s.claimParams }), async (req, res) =>
  ok(req, res, await claims.submitClaim(req, sid(req), req.valid.params.id, req.valid.params.type)));
sellerCatalogueRouter.post('/seller/products/:id/claims/:type/withdraw', products, validate({ params: s.claimParams }), async (req, res) =>
  ok(req, res, await claims.withdrawClaim(req, sid(req), req.valid.params.id, req.valid.params.type)));
sellerCatalogueRouter.post('/seller/products/:id/claims/:type/evidence', products, uploadLimiter, evidenceUpload, validate({ params: s.claimParams, body: s.evidenceUploadBody }), async (req, res) =>
  created(req, res, await claims.uploadEvidence(req, sid(req), req.valid.params.id, req.valid.params.type, req.file)));
sellerCatalogueRouter.delete('/seller/products/:id/claims/:type/evidence/:evidenceId', products, validate({ params: s.evidenceParams }), async (req, res) =>
  ok(req, res, await claims.deleteEvidence(req, sid(req), req.valid.params.id, req.valid.params.type, req.valid.params.evidenceId)));
sellerCatalogueRouter.get('/seller/products/:id/claims/:type/evidence/:evidenceId/file', products, validate({ params: s.evidenceParams }), async (req, res) =>
  sendPrivateFile(res, await claims.openOwnEvidence(sid(req), req.valid.params.id, req.valid.params.evidenceId)));

sellerCatalogueRouter.get('/seller/inventory', stock, validate({ query: s.inventoryQuery }), async (req, res) => paged(req, res, await inventory.listInventory(sid(req), req.valid.query)));
sellerCatalogueRouter.get('/seller/inventory/alerts', stock, async (req, res) => ok(req, res, await inventory.lowStockAlerts(sid(req), req.auth.userId)));
sellerCatalogueRouter.post('/seller/inventory/alerts/read', stock, async (req, res) => ok(req, res, await inventory.markAlertsRead(req.auth.userId)));
sellerCatalogueRouter.post('/seller/inventory/:variantId/adjustments', stock, validate({ params: s.variantIdParams, body: s.adjustmentBody }), async (req, res) =>
  created(req, res, await inventory.adjustStock(req, sid(req), req.valid.params.variantId, req.valid.body)));
sellerCatalogueRouter.patch('/seller/inventory/:variantId', stock, validate({ params: s.variantIdParams, body: s.thresholdBody }), async (req, res) =>
  ok(req, res, await inventory.setLowStockThreshold(req, sid(req), req.valid.params.variantId, req.valid.body.lowStockThreshold)));
sellerCatalogueRouter.get('/seller/inventory/:variantId/movements', stock, validate({ params: s.variantIdParams, query: s.movementsQuery }), async (req, res) =>
  paged(req, res, await inventory.listMovements(sid(req), req.valid.params.variantId, req.valid.query)));

// ---- Administration (mounted inside the admin router, after authentication and MFA) --------------------------------------

export const adminCatalogueRouter = Router();
const view = requirePermission('products.view');

adminCatalogueRouter.get('/admin/products', view, validate({ query: s.moderationQuery }), async (req, res) => paged(req, res, await moderation.listProducts(req.valid.query)));
adminCatalogueRouter.get('/admin/products/:id', view, validate({ params: s.idParams }), async (req, res) => ok(req, res, await moderation.getProduct(req.valid.params.id)));
adminCatalogueRouter.post('/admin/products/:id/approve', requirePermission('products.approve'), validate({ params: s.idParams, body: s.approveBody }), async (req, res) =>
  ok(req, res, await moderation.approveProduct(req, req.valid.params.id, req.valid.body)));
adminCatalogueRouter.post('/admin/products/:id/reject', requirePermission('products.moderate'), validate({ params: s.idParams, body: s.reasonBody }), async (req, res) =>
  ok(req, res, await moderation.rejectProduct(req, req.valid.params.id, req.valid.body)));
adminCatalogueRouter.patch('/admin/products/:id', requirePermission('products.moderate'), validate({ params: s.idParams, body: s.moderatorEditBody }), async (req, res) =>
  ok(req, res, await moderation.editProduct(req, req.valid.params.id, req.valid.body)));
adminCatalogueRouter.post('/admin/products/:id/notes', requirePermission('products.moderate'), validate({ params: s.idParams, body: s.noteBody }), async (req, res) =>
  ok(req, res, await moderation.addNote(req, req.valid.params.id, req.valid.body)));
adminCatalogueRouter.put('/admin/products/:id/featured', requirePermission('collections.manage'), validate({ params: s.idParams, body: s.featuredBody }), async (req, res) =>
  ok(req, res, await moderation.setFeatured(req, req.valid.params.id, req.valid.body)));

const verify = requirePermission('products.verify_claims');
adminCatalogueRouter.post('/admin/products/:id/claims/:claimId/verify', verify, validate({ params: s.reviewClaimParams, body: s.verifyClaimBody }), async (req, res) =>
  ok(req, res, await claims.verifyClaim(req, req.valid.params.id, req.valid.params.claimId, req.valid.body)));
adminCatalogueRouter.post('/admin/products/:id/claims/:claimId/reject', verify, validate({ params: s.reviewClaimParams, body: s.reasonBody }), async (req, res) =>
  ok(req, res, await claims.rejectClaim(req, req.valid.params.id, req.valid.params.claimId, req.valid.body)));
adminCatalogueRouter.post('/admin/products/:id/claims/:claimId/start-review', verify, validate({ params: s.reviewClaimParams }), async (req, res) =>
  ok(req, res, await claims.startReview(req, req.valid.params.id, req.valid.params.claimId)));
adminCatalogueRouter.post('/admin/products/:id/claims/:claimId/request-correction', verify, validate({ params: s.reviewClaimParams, body: s.remarksBody }), async (req, res) =>
  ok(req, res, await claims.requestCorrection(req, req.valid.params.id, req.valid.params.claimId, req.valid.body)));
// GI tag verification queue and case view (Phase 5).
adminCatalogueRouter.get('/admin/gi-verifications', verify, validate({ query: s.giQueueQuery }), async (req, res) => paged(req, res, await gi.listGiVerifications(req.valid.query)));
adminCatalogueRouter.get('/admin/gi-verifications/:claimId', verify, validate({ params: s.giClaimParams }), async (req, res) => ok(req, res, await gi.getGiVerification(req.valid.params.claimId)));
adminCatalogueRouter.get('/admin/products/:id/evidence/:evidenceId/file', verify, validate({ params: s.reviewEvidenceParams }), async (req, res) =>
  sendPrivateFile(res, await claims.openEvidenceForReviewer(req, req.valid.params.id, req.valid.params.evidenceId)));
adminCatalogueRouter.get('/admin/products/:id/claims/:claimId/document', verify, validate({ params: s.reviewClaimParams }), async (req, res) => {
  const { doc, stream } = await claims.openClaimDocumentForReviewer(req, req.valid.params.id, req.valid.params.claimId);
  sendPrivateFile(res, { doc, stream });
});

adminCatalogueRouter.get('/admin/inventory', view, validate({ query: s.inventoryQuery }), async (req, res) => paged(req, res, await inventory.listInventory(null, req.valid.query)));
adminCatalogueRouter.get('/admin/inventory/:variantId/movements', view, validate({ params: s.variantIdParams, query: s.movementsQuery }), async (req, res) =>
  paged(req, res, await inventory.listMovements(null, req.valid.params.variantId, req.valid.query)));

const taxonomyManage = requirePermission('categories.manage');
for (const [kind, path, bodies] of [['category', 'categories', s.categoryBodies], ['craft', 'crafts', s.craftBodies], ['region', 'regions', s.regionBodies]]) {
  adminCatalogueRouter.get(`/admin/${path}`, taxonomyManage, async (req, res) => ok(req, res, await taxonomy.list(kind)));
  adminCatalogueRouter.post(`/admin/${path}`, taxonomyManage, validate({ body: bodies.create }), async (req, res) => created(req, res, await taxonomy.create(req, kind, req.valid.body)));
  adminCatalogueRouter.patch(`/admin/${path}/:id`, taxonomyManage, validate({ params: s.idParams, body: bodies.update }), async (req, res) =>
    ok(req, res, await taxonomy.update(req, kind, req.valid.params.id, req.valid.body)));
  adminCatalogueRouter.delete(`/admin/${path}/:id`, taxonomyManage, validate({ params: s.idParams }), async (req, res) => ok(req, res, await taxonomy.remove(req, kind, req.valid.params.id)));
}

const merchandising = requirePermission('collections.manage');
adminCatalogueRouter.get('/admin/collections', merchandising, async (req, res) => ok(req, res, await collections.list()));
adminCatalogueRouter.post('/admin/collections', merchandising, validate({ body: s.collectionBodies.create }), async (req, res) => created(req, res, await collections.create(req, req.valid.body)));
adminCatalogueRouter.get('/admin/collections/:id', merchandising, validate({ params: s.idParams }), async (req, res) => ok(req, res, await collections.get(req.valid.params.id)));
adminCatalogueRouter.patch('/admin/collections/:id', merchandising, validate({ params: s.idParams, body: s.collectionBodies.update }), async (req, res) =>
  ok(req, res, await collections.update(req, req.valid.params.id, req.valid.body)));
adminCatalogueRouter.delete('/admin/collections/:id', merchandising, validate({ params: s.idParams }), async (req, res) => ok(req, res, await collections.remove(req, req.valid.params.id)));
adminCatalogueRouter.put('/admin/collections/:id/products', merchandising, validate({ params: s.idParams, body: s.collectionProductsBody }), async (req, res) =>
  ok(req, res, await collections.setProducts(req, req.valid.params.id, req.valid.body.productIds)));
