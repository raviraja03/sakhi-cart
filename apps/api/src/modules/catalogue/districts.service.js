import { ApiError } from '../../utils/ApiError.js';
import { PUBLIC_FROM, PUBLIC_WHERE } from './search.service.js';
import { rows } from './shared.js';

/**
 * Districts (client feedback, Phase 4). The master is the `districts` table (migration 0022); each district belongs to
 * a state in `regions`. A product is "from" a district when its seller is linked to that district (sellers.district_id,
 * filled from the seller's own district and state, or set by an administrator). Counts use exactly the storefront's
 * visibility rule (PUBLIC_FROM / PUBLIC_WHERE), so a count always matches what the district page lists.
 */

// Counted per district (LATERAL), only for the districts the query returns: the district filter comes first and uses
// sellers_district_idx, so asking for one district never aggregates the whole catalogue.
const SELECT = `
  SELECT d.id, d.slug, d.name, d.name_hi, r.slug AS state_slug, r.name AS state_name,
         k.product_count, k.seller_count
    FROM districts d
    JOIN regions r ON r.id = d.region_id AND r.is_active
    CROSS JOIN LATERAL (
      SELECT count(DISTINCT p.id)::int AS product_count, count(DISTINCT s.id)::int AS seller_count
        ${PUBLIC_FROM}
       WHERE ${PUBLIC_WHERE} AND s.district_id = d.id
    ) k
   WHERE d.is_active`;
const ORDER = 'ORDER BY r.sort_order, r.name, d.sort_order, d.name';

export const toDistrict = (d) => ({
  id: d.id,
  slug: d.slug,
  name: d.name,
  nameHi: d.name_hi,
  state: { slug: d.state_slug, name: d.state_name },
  productCount: d.product_count,
  sellerCount: d.seller_count,
});

const escapeLike = (s) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

/** Active districts, optionally of one state (an unknown state is a 404) and matching `q` in either language. */
export async function listDistricts({ state, q } = {}) {
  const where = [];
  const replacements = {};
  if (state) {
    const [region] = await rows('SELECT id FROM regions WHERE slug = :state AND is_active', { state });
    if (!region) throw ApiError.notFound('State not found.');
    where.push('r.slug = :state');
    replacements.state = state;
  }
  if (q) {
    where.push(`(d.name ILIKE :like OR d.name_hi ILIKE :like OR EXISTS (SELECT 1 FROM unnest(d.aliases) a WHERE a ILIKE :like))`);
    replacements.like = `%${escapeLike(q)}%`;
  }
  const list = await rows(`${SELECT} ${where.map((w) => `AND ${w}`).join(' ')} ${ORDER}`, replacements);
  return list.map(toDistrict);
}

/** One district by its state and district slugs (slugs are unique within a state, not across states). */
export async function getDistrict(state, district) {
  const [row] = await rows(`${SELECT} AND r.slug = :state AND d.slug = :district`, { state, district });
  if (!row) throw ApiError.notFound('District not found.');
  return toDistrict(row);
}
