import { models } from '../../db/models/index.js';
import { ApiError } from '../../utils/ApiError.js';

/**
 * The seller's state and district from the masters (client feedback, Phase 6). The district must be active and belong
 * to the chosen active state; both ids come from the client, so neither is trusted. Returns the seller columns to set:
 * the ids, plus the state and district names in the existing text columns the application and storefront read.
 */
export async function sellerLocation({ regionId, districtId }, transaction) {
  const region = await models.Region.findOne({ where: { id: regionId, isActive: true }, transaction });
  if (!region) throw ApiError.validation({ regionId: 'Choose your state from the list.' });
  const district = await models.District.findOne({ where: { id: districtId, isActive: true }, transaction });
  if (!district) throw ApiError.validation({ districtId: 'Choose your district from the list.' });
  if (district.regionId !== region.id) throw ApiError.validation({ districtId: 'This district is not in the state you chose.' });
  return { regionId: region.id, state: region.name, districtId: district.id, district: district.name, districtSource: 'SELLER' };
}

/** The region whose name is this state text, or null (for a state typed without the district master). */
export async function regionIdForState(state, transaction) {
  if (!state) return null;
  const region = await models.Region.findOne({ where: { name: state, isActive: true }, attributes: ['id'], transaction });
  return region?.id ?? null;
}
