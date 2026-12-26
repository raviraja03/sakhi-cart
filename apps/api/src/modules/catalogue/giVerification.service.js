import { mediaUrl } from '../../integrations/mediaStore.js';
import { models } from '../../db/models/index.js';
import { ApiError } from '../../utils/ApiError.js';
import { CLAIM_STATUSES } from './rules.js';
import { BADGE_CLAIM } from './search.service.js';
import { rows, toClaim } from './shared.js';

/**
 * GI tag verification (client feedback, Phase 5): the reviewers' queue and case view, and the seller's overview. The
 * claims themselves, their evidence and every decision live in claims.service.js; this module only reads.
 */

const OPEN = ['PENDING', 'UNDER_REVIEW'];
const primaryImage = `(SELECT m.small_key FROM product_media m WHERE m.product_id = p.id ORDER BY m.is_primary DESC, m.sort_order, m.created_at LIMIT 1)`;
const badgeSql = BADGE_CLAIM.replaceAll('pv.', 'pp.');

// ---- Reviewer ------------------------------------------------------------------------------------------------------------

/** GI claims that were submitted at least once, or are in any status but a never-submitted draft. Open ones first. */
export async function listGiVerifications({ status, q, page, pageSize }) {
  const where = ["pp.provenance_type = 'GI'", "(pp.submitted_at IS NOT NULL OR pp.verification_status <> 'UNVERIFIED')"];
  const replacements = { limit: pageSize, offset: (page - 1) * pageSize };
  if (status === 'OPEN') where.push("pp.verification_status IN ('PENDING','UNDER_REVIEW')");
  else if (status) { where.push('pp.verification_status = :status'); replacements.status = status; }
  if (q) {
    where.push('(p.title ILIKE :q OR s.display_name ILIKE :q OR pp.gi_name ILIKE :q OR pp.reference_code ILIKE :q)');
    replacements.q = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  }
  const base = `FROM product_provenance pp JOIN products p ON p.id = pp.product_id JOIN sellers s ON s.id = p.seller_id
    LEFT JOIN regions r ON r.id = pp.origin_region_id LEFT JOIN users ru ON ru.id = pp.reviewed_by`;
  const list = await rows(
    `SELECT pp.id, pp.verification_status, pp.gi_name, pp.reference_code, pp.origin_place, r.name AS origin_region, pp.submitted_at,
            pp.reviewed_at, pp.valid_until, pp.updated_at, ${badgeSql} AS badge_active, ru.full_name AS reviewer,
            p.id AS product_id, p.title AS product_title, p.slug AS product_slug, p.status AS product_status, ${primaryImage} AS image_key,
            s.id AS seller_id, s.display_name AS seller_name, count(*) OVER()::int AS total
       ${base} WHERE ${where.join(' AND ')}
      ORDER BY (pp.verification_status IN ('PENDING','UNDER_REVIEW')) DESC, pp.submitted_at ASC NULLS LAST, pp.updated_at DESC
      LIMIT :limit OFFSET :offset`,
    replacements,
  );
  const counts = await rows(
    `SELECT pp.verification_status AS status, count(*)::int AS n FROM product_provenance pp
      WHERE pp.provenance_type = 'GI' AND (pp.submitted_at IS NOT NULL OR pp.verification_status <> 'UNVERIFIED') GROUP BY 1`,
  );
  const byStatus = Object.fromEntries(CLAIM_STATUSES.map((st) => [st, 0]));
  for (const c of counts) byStatus[c.status] = c.n;
  return {
    total: list[0]?.total ?? 0,
    counts: { ...byStatus, OPEN: OPEN.reduce((n, st) => n + byStatus[st], 0) },
    items: list.map((x) => ({
      id: x.id,
      status: x.verification_status,
      giName: x.gi_name,
      referenceCode: x.reference_code,
      origin: x.origin_place ?? x.origin_region ?? null,
      submittedAt: x.submitted_at,
      reviewedAt: x.reviewed_at,
      validUntil: x.valid_until,
      badgeActive: x.badge_active,
      reviewer: x.reviewer,
      product: { id: x.product_id, title: x.product_title, slug: x.product_slug, status: x.product_status, imageUrl: x.image_key ? mediaUrl(x.image_key) : null },
      seller: { id: x.seller_id, name: x.seller_name },
    })),
  };
}

/** One GI claim with its product, seller and full history (internal notes included), for a reviewer. */
export async function getGiVerification(claimId) {
  const claim = await models.ProductProvenance.findOne({
    where: { id: claimId, provenanceType: 'GI' },
    include: [
      { model: models.ProvenanceEvidence, as: 'provenanceEvidence' },
      { model: models.Region, as: 'originRegion' },
      { model: models.User, as: 'reviewedByUser', attributes: ['id', 'fullName'] },
      { model: models.User, as: 'verifiedByUser', attributes: ['id', 'fullName'] },
    ],
  });
  if (!claim) throw ApiError.notFound('GI verification not found.');
  const [product] = await rows(
    `SELECT p.id, p.title, p.slug, p.status, p.short_description, ${primaryImage} AS image_key, c.name AS category, cr.name AS craft, r.name AS region,
            s.id AS seller_id, s.display_name AS seller_name, s.slug AS seller_slug, s.status AS seller_status, s.seller_type, s.district AS seller_district, s.state AS seller_state
       FROM products p JOIN sellers s ON s.id = p.seller_id LEFT JOIN categories c ON c.id = p.category_id
       LEFT JOIN crafts cr ON cr.id = p.craft_id LEFT JOIN regions r ON r.id = p.region_id WHERE p.id = :id`,
    { id: claim.productId },
  );
  const history = await rows(
    `SELECT h.id, h.from_status, h.to_status, h.note, h.visible_to_seller, h.created_at, u.full_name AS actor
       FROM product_status_history h LEFT JOIN users u ON u.id = h.actor_user_id
      WHERE h.product_id = :id AND h.kind = 'CLAIM' AND h.provenance_type = 'GI' ORDER BY h.created_at, h.id`,
    { id: claim.productId },
  );
  return {
    claim: {
      ...toClaim(claim),
      originRegion: claim.originRegion ? { id: claim.originRegion.id, slug: claim.originRegion.slug, name: claim.originRegion.name } : null,
      reviewer: claim.reviewedByUser?.fullName ?? null,
      verifiedBy: claim.verifiedByUser?.fullName ?? null,
    },
    product: {
      id: product.id, title: product.title, slug: product.slug, status: product.status, shortDescription: product.short_description,
      imageUrl: product.image_key ? mediaUrl(product.image_key) : null, category: product.category, craft: product.craft, region: product.region,
    },
    seller: {
      id: product.seller_id, name: product.seller_name, slug: product.seller_slug, status: product.seller_status, type: product.seller_type,
      district: product.seller_district, state: product.seller_state,
    },
    history: history.map((h) => ({ id: h.id, fromStatus: h.from_status, toStatus: h.to_status, note: h.note, internal: !h.visible_to_seller, by: h.actor, at: h.created_at })),
  };
}

// ---- Seller --------------------------------------------------------------------------------------------------------------

/** The seller's products (archived ones left out) with the state of their GI verification. */
export async function sellerGiOverview(sellerId) {
  const list = await rows(
    `SELECT p.id, p.title, p.slug, p.status, ${primaryImage} AS image_key,
            pp.id AS claim_id, pp.verification_status, pp.gi_name, pp.review_note, pp.submitted_at, pp.reviewed_at, pp.valid_until,
            CASE WHEN pp.id IS NULL THEN false ELSE ${badgeSql} END AS badge_active
       FROM products p LEFT JOIN product_provenance pp ON pp.product_id = p.id AND pp.provenance_type = 'GI'
      WHERE p.seller_id = :sellerId AND p.status <> 'ARCHIVED'
      ORDER BY (pp.verification_status IN ('CORRECTION_REQUIRED')) DESC NULLS LAST, pp.updated_at DESC NULLS LAST, p.updated_at DESC
      LIMIT 500`,
    { sellerId },
  );
  return list.map((x) => ({
    product: { id: x.id, title: x.title, slug: x.slug, status: x.status, imageUrl: x.image_key ? mediaUrl(x.image_key) : null },
    claim: x.claim_id
      ? { id: x.claim_id, status: x.verification_status, giName: x.gi_name, reviewNote: x.review_note, submittedAt: x.submitted_at, reviewedAt: x.reviewed_at, validUntil: x.valid_until, badgeActive: x.badge_active }
      : null,
  }));
}
