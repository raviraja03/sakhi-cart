import { z } from 'zod';
import { paginationQuery } from '../../utils/pagination.js';
import { CLAIM_STATUSES, CLAIM_TYPES, LIMITS, PRODUCT_STATUSES } from './rules.js';

const uuid = z.uuid('Invalid id.');
const slug = z.string().trim().min(1).max(160).regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'Use lowercase letters, digits and hyphens.');
const text = (max) => z.string().trim().max(max);
const optionalText = (max) => text(max).nullable().optional();
const money = z.number().int('Use whole paise.').min(1, 'Enter a price above zero.').max(LIMITS.maxPriceMinor, 'This price is too high.');
const sku = z.string().trim().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/, 'SKUs use letters, digits, dot, dash or underscore (up to 64).');
const nonEmpty = (v) => Object.keys(v).length > 0;

export const idParams = { id: uuid };
export const variantParams = { id: uuid, variantId: uuid };
export const mediaParams = { id: uuid, mediaId: uuid };
export const claimParams = { id: uuid, type: z.enum(CLAIM_TYPES) };
export const evidenceParams = { id: uuid, type: z.enum(CLAIM_TYPES), evidenceId: uuid };
export const reviewClaimParams = { id: uuid, claimId: uuid };
export const reviewEvidenceParams = { id: uuid, evidenceId: uuid };
export const slugParams = { slug };

// ---- Products (seller) ----------------------------------------------------------------------------------------------

const options = z
  .record(z.string().trim().min(1).max(30), z.string().trim().min(1).max(40))
  .refine((o) => Object.keys(o).length <= LIMITS.optionNames, `Use at most ${LIMITS.optionNames} options.`);

const discountRule = (v) => v.compareAtPriceMinor == null || v.priceMinor == null || v.compareAtPriceMinor > v.priceMinor;
const discountMessage = { message: 'The original price must be higher than the selling price, or left empty.', path: ['compareAtPriceMinor'] };

const variantFields = {
  sku: sku.optional(),
  title: optionalText(80),
  options: options.optional(),
  priceMinor: money,
  compareAtPriceMinor: money.nullable().optional(),
  weightGrams: z.number().int().min(1).max(100_000).nullable().optional(),
  stock: z.number().int().min(0).max(LIMITS.maxStock).optional(),
  lowStockThreshold: z.number().int().min(0).max(1000).optional(),
  isActive: z.boolean().optional(),
};
export const variantBody = z.object(variantFields).strict().refine(discountRule, discountMessage);

export const updateVariantBody = z
  .object({
    sku: sku.optional(),
    title: optionalText(80),
    options: options.optional(),
    priceMinor: money.optional(),
    compareAtPriceMinor: money.nullable().optional(),
    weightGrams: z.number().int().min(1).max(100_000).nullable().optional(),
    isActive: z.boolean().optional(),
  })
  .strict()
  .refine(nonEmpty, 'Provide at least one field to change.')
  .refine(discountRule, discountMessage);

const dimensions = z
  .object({
    length: z.number().positive().max(10_000).optional(),
    width: z.number().positive().max(10_000).optional(),
    height: z.number().positive().max(10_000).optional(),
    unit: z.enum(['cm', 'in', 'm']).default('cm'),
    text: text(120).optional(),
  })
  .strict();

const productFields = {
  title: z.string().trim().min(3, 'Give the product a title of at least 3 characters.').max(150),
  shortDescription: optionalText(300),
  description: optionalText(10_000),
  categoryId: uuid,
  craftId: uuid.nullable().optional(),
  regionId: uuid.nullable().optional(),
  materials: z.array(z.string().trim().min(1).max(60)).max(LIMITS.materials).optional(),
  colour: optionalText(60),
  careInstructions: optionalText(2000),
  dimensions: dimensions.nullable().optional(),
  weightGrams: z.number().int().min(1).max(100_000).nullable().optional(),
  tags: z.array(z.string().trim().min(1).max(40)).max(LIMITS.tags).optional(),
  hsnCode: z.string().trim().regex(/^[0-9]{4,8}$/, 'HSN codes have 4 to 8 digits.').nullable().optional(),
  madeToOrder: z.boolean().optional(),
  leadTimeDays: z.number().int().min(1).max(120).nullable().optional(),
};

export const createProductBody = z
  .object({
    ...productFields,
    // Either one variant inline (price, sku, stock) or a `variants` list.
    sku: sku.optional(),
    priceMinor: money.optional(),
    compareAtPriceMinor: money.nullable().optional(),
    stock: z.number().int().min(0).max(LIMITS.maxStock).optional(),
    lowStockThreshold: z.number().int().min(0).max(1000).optional(),
    variants: z.array(variantBody).min(1).max(LIMITS.variants).optional(),
  })
  .strict()
  .refine((v) => v.variants?.length || v.priceMinor !== undefined, { message: 'Enter a price.', path: ['priceMinor'] })
  .refine(discountRule, discountMessage)
  .refine((v) => !v.madeToOrder || v.leadTimeDays, { message: 'Say how many days it takes to make.', path: ['leadTimeDays'] });

// Price, stock, status, seller and approval fields are not here: they have their own endpoints and rules.
export const updateProductBody = z
  .object(Object.fromEntries(Object.entries(productFields).map(([k, s]) => [k, s.optional()])))
  .strict()
  .refine(nonEmpty, 'Provide at least one field to change.');

export const listOwnProductsQuery = z
  .object({ ...paginationQuery(20), status: z.enum(PRODUCT_STATUSES).optional(), q: z.string().trim().min(1).max(100).optional() })
  .strict();

export const mediaUploadBody = z.object({ altText: z.string().trim().min(3, 'Describe the photo in a few words (for people using screen readers).').max(200) }).strict();
export const updateMediaBody = z
  .object({ altText: z.string().trim().min(3).max(200).optional(), isPrimary: z.literal(true).optional() })
  .strict()
  .refine(nonEmpty, 'Provide at least one field to change.');
export const reorderMediaBody = z.object({ ids: z.array(uuid).min(1).max(LIMITS.images) }).strict();

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD.').refine((v) => !Number.isNaN(Date.parse(`${v}T00:00:00Z`)), 'Enter a real date.');
const giText = (max) => z.string().trim().min(2, 'Enter at least 2 characters.').max(max).nullable().optional();

/** GI fields (giName and the rest) are accepted for GI claims only; the service refuses them on other types. */
export const claimBody = z
  .object({
    claimText: optionalText(500),
    referenceCode: optionalText(80),
    onboardingDocumentId: uuid.nullable().optional(),
    giName: giText(200),
    giProprietor: giText(200),
    giAuthorisedUser: giText(200),
    giAuthorisedUserNumber: z.string().trim().min(1).max(80).nullable().optional(),
    originPlace: giText(200),
    originRegionId: uuid.nullable().optional(),
    validUntil: isoDate.nullable().optional(),
  })
  .strict();
export const evidenceUploadBody = z.object({}).strict();

// ---- Inventory ------------------------------------------------------------------------------------------------------

export const adjustmentBody = z
  .object({
    type: z.enum(['RECEIPT', 'RETURN', 'DAMAGE', 'ADJUSTMENT']),
    quantity: z.number().int().min(-LIMITS.maxStock).max(LIMITS.maxStock).optional(),
    setOnHand: z.number().int().min(0).max(LIMITS.maxStock).optional(),
    note: optionalText(300),
  })
  .strict()
  .superRefine((v, ctx) => {
    if (v.type === 'ADJUSTMENT') {
      if ((v.quantity === undefined) === (v.setOnHand === undefined)) ctx.addIssue({ code: 'custom', path: ['quantity'], message: 'Give either the change (quantity) or the counted stock (setOnHand).' });
      if (!v.note) ctx.addIssue({ code: 'custom', path: ['note'], message: 'Say why the stock is being corrected.' });
    } else {
      if (v.setOnHand !== undefined) ctx.addIssue({ code: 'custom', path: ['setOnHand'], message: 'Only a stock count (ADJUSTMENT) can set the number directly.' });
      if (!v.quantity || v.quantity < 1) ctx.addIssue({ code: 'custom', path: ['quantity'], message: 'Enter how many units (1 or more).' });
    }
  });

export const thresholdBody = z.object({ lowStockThreshold: z.number().int().min(0).max(1000) }).strict();
export const inventoryQuery = z
  .object({
    ...paginationQuery(25),
    q: z.string().trim().min(1).max(100).optional(),
    lowStock: z.enum(['true', 'false']).transform((v) => v === 'true').optional(),
    productId: uuid.optional(),
  })
  .strict();
export const movementsQuery = z.object(paginationQuery(25)).strict();
export const variantIdParams = { variantId: uuid };

// ---- Moderation (admin) -------------------------------------------------------------------------------------------------

export const moderationQuery = z
  .object({
    ...paginationQuery(25),
    status: z.enum(PRODUCT_STATUSES).optional(),
    q: z.string().trim().min(1).max(100).optional(),
    sellerId: uuid.optional(),
    claims: z.enum(['PENDING']).optional(),
    featured: z.enum(['true']).transform(() => true).optional(),
  })
  .strict();
export const approveBody = z.object({ note: optionalText(1000), publish: z.boolean().optional() }).strict();
export const reasonBody = z.object({ reason: z.string().trim().min(5, 'Give the seller a clear reason (at least 5 characters).').max(1000) }).strict();
export const noteBody = z.object({ note: z.string().trim().min(2).max(2000) }).strict();
export const verifyClaimBody = z.object({ note: optionalText(1000), validUntil: isoDate.nullable().optional() }).strict();
export const remarksBody = z.object({ remarks: z.string().trim().min(5, 'Tell the seller what to correct (at least 5 characters).').max(1000) }).strict();
export const giQueueQuery = z
  .object({
    ...paginationQuery(25),
    status: z.enum([...CLAIM_STATUSES, 'OPEN']).optional(),
    q: z.string().trim().min(1).max(100).optional(),
  })
  .strict();
export const giClaimParams = { claimId: uuid };
export const featuredBody = z.object({ featured: z.boolean(), rank: z.number().int().min(0).max(1000).optional() }).strict();

// ---- Taxonomy and collections (admin) ----------------------------------------------------------------------------------

const taxonomyBase = {
  name: z.string().trim().min(2).max(80),
  slug: slug.optional(),
  description: optionalText(1000),
  sortOrder: z.number().int().min(0).max(10_000).optional(),
  isActive: z.boolean().optional(),
};
const withPartial = (shape) => ({
  create: z.object(shape).strict(),
  update: z.object(Object.fromEntries(Object.entries(shape).map(([k, s]) => [k, s.optional()]))).strict().refine(nonEmpty, 'Provide at least one field to change.'),
});
// gstRateBp: GST contained in the prices of this category (basis points, 1200 = 12%); empty = parent's rate, then the default.
export const categoryBodies = withPartial({ ...taxonomyBase, parentId: uuid.nullable().optional(), gstRateBp: z.number().int().min(0).max(2800).nullable().optional() });
export const craftBodies = withPartial({ ...taxonomyBase, primaryRegionId: uuid.nullable().optional() });
export const regionBodies = withPartial({ ...taxonomyBase, regionType: z.enum(['STATE', 'UNION_TERRITORY', 'ZONE']).optional() });

const slugList = z.array(slug).max(20);
export const ruleFilters = z
  .object({
    category: slugList.optional(),
    subcategory: slugList.optional(),
    seller: slugList.optional(),
    craft: slugList.optional(),
    region: slugList.optional(),
    material: z.array(z.string().trim().min(1).max(60)).max(20).optional(),
    identity: z.array(z.enum(['handmade', 'odop', 'gi', 'shg'])).max(4).optional(),
    flags: z.array(z.enum(['new', 'bestSeller'])).max(2).optional(),
    tag: z.string().trim().min(1).max(40).optional(),
    minPrice: z.number().int().min(0).optional(),
    maxPrice: z.number().int().min(0).optional(),
    inStock: z.boolean().optional(),
  })
  .strict()
  .refine(nonEmpty, 'Add at least one filter.');
const collectionShape = {
  title: z.string().trim().min(2).max(120),
  slug: slug.optional(),
  description: optionalText(1000),
  collectionType: z.enum(['MANUAL', 'RULE']).optional(),
  rule: z.object({ filters: ruleFilters.optional(), sort: z.enum(['popularity', 'newest', 'price-asc', 'price-desc', 'manual']).optional() }).strict().nullable().optional(),
  sortOrder: z.number().int().min(0).max(10_000).optional(),
  isActive: z.boolean().optional(),
  showOnHomepage: z.boolean().optional(),
  homepageRank: z.number().int().min(0).max(1000).optional(),
};
export const collectionBodies = withPartial(collectionShape);
export const collectionProductsBody = z.object({ productIds: z.array(uuid).max(200) }).strict();

// ---- Public catalogue ---------------------------------------------------------------------------------------------------

const many = (schema) => z.union([schema, z.array(schema).max(20)]).transform((v) => [].concat(v));
const priceParam = z.coerce.number().int().min(0).max(LIMITS.maxPriceMinor);

export const publicProductsQuery = z
  .object({
    ...paginationQuery(24),
    q: z.string().trim().min(1).max(100).optional(),
    sort: z.enum(['relevance', 'newest', 'price-asc', 'price-desc', 'popularity', 'price_asc', 'price_desc']).optional(),
    category: many(slug).optional(),
    subcategory: many(slug).optional(),
    seller: many(slug).optional(),
    craft: many(slug).optional(),
    region: many(slug).optional(),
    district: many(uuid).optional(), // district ids from GET /districts; validated against the master in the service
    material: many(z.string().trim().min(1).max(60)).optional(),
    identity: many(z.enum(['handmade', 'odop', 'gi', 'shg', 'gi-tag', 'shg-products'])).optional(),
    flags: many(z.enum(['new', 'bestSeller'])).optional(),
    tag: z.string().trim().min(1).max(40).optional(),
    collection: slug.optional(),
    inStock: z.enum(['true', 'false']).transform((v) => v === 'true').optional(),
    featured: z.enum(['true', 'false']).transform((v) => v === 'true').optional(),
    handmade: z.enum(['true', 'false']).transform((v) => v === 'true').optional(), // kept for older clients: same as identity=handmade
    minPrice: priceParam.optional(),
    maxPrice: priceParam.optional(),
    facets: z.enum(['true', 'false']).transform((v) => v === 'true').optional(),
  })
  .strict()
  .refine((q) => q.minPrice == null || q.maxPrice == null || q.minPrice <= q.maxPrice, { message: 'minPrice must not be greater than maxPrice.', path: ['minPrice'] });

export const districtsQuery = z
  .object({ state: slug.optional(), q: z.string().trim().min(1).max(60).optional() })
  .strict();
export const districtParams = { state: slug, district: slug };

export const byIdsQuery = z
  .object({ ids: z.string().trim().max(50 * 37).transform((v) => v.split(',').map((s) => s.trim()).filter(Boolean)).pipe(z.array(uuid).max(50)) })
  .strict();
export const suggestionsQuery = z.object({ q: z.string().trim().min(1).max(100) }).strict();
export const sellersQuery = z
  .object({
    region: slug.optional(),
    craft: slug.optional(),
    groupType: z.enum(['shg', 'artisan', 'home-entrepreneur', 'cooperative', 'other']).optional(),
    limit: z.coerce.number().int().min(1).max(100).optional(),
  })
  .strict();
export const collectionsQuery = z.object({ homepage: z.enum(['true', 'false']).transform((v) => v === 'true').optional() }).strict();

/** Moderator corrections: content fields only, with an optional reason shown to the seller in the history. */
export const moderatorEditBody = z
  .object({
    ...Object.fromEntries(['title', 'shortDescription', 'description', 'categoryId', 'craftId', 'regionId', 'materials', 'colour', 'careInstructions', 'dimensions', 'weightGrams', 'tags', 'hsnCode'].map((k) => [k, productFields[k].optional()])),
    reason: optionalText(300),
  })
  .strict()
  .refine((v) => Object.keys(v).some((k) => k !== 'reason'), 'Provide at least one field to change.');
