import { models, sequelize } from '../../db/models/index.js';
import { mediaUrl } from '../../integrations/mediaStore.js';
import { recordAudit } from '../audit/audit.service.js';
import { removePublicImage, storePublicImage } from '../backoffice/images.js';

/**
 * Store images shown on the seller's public page: a profile picture (logo or group photo) and a wide cover picture.
 * Uploads are re-encoded like product photos (location and camera data removed). Public images do not need review:
 * staff can still remove anything unsuitable, and the change is in the audit log.
 */
const FIELD = { logo: 'logoKey', cover: 'coverKey' };

export const storeImages = (seller) => ({ logoUrl: mediaUrl(seller.logoKey), coverUrl: mediaUrl(seller.coverKey) });

export async function setStoreImage(req, sellerId, kind, buffer) {
  const stored = await storePublicImage('sellers', sellerId, buffer);
  let previous = null;
  try {
    const seller = await sequelize.transaction(async (transaction) => {
      const s = await models.Seller.findByPk(sellerId, { transaction, lock: transaction.LOCK.UPDATE });
      previous = s[FIELD[kind]];
      await s.update({ [FIELD[kind]]: stored.key }, { transaction });
      await recordAudit(req, { action: `seller.${kind}_set`, entityType: 'seller', entityId: sellerId, before: { key: previous }, after: { key: stored.key } }, { transaction });
      return s;
    });
    await removePublicImage(previous);
    return storeImages(seller);
  } catch (error) {
    await removePublicImage(stored.key);
    throw error;
  }
}

export async function removeStoreImage(req, sellerId, kind) {
  let previous = null;
  const seller = await sequelize.transaction(async (transaction) => {
    const s = await models.Seller.findByPk(sellerId, { transaction, lock: transaction.LOCK.UPDATE });
    previous = s[FIELD[kind]];
    if (previous) {
      await s.update({ [FIELD[kind]]: null }, { transaction });
      await recordAudit(req, { action: `seller.${kind}_remove`, entityType: 'seller', entityId: sellerId, before: { key: previous } }, { transaction });
    }
    return s;
  });
  await removePublicImage(previous);
  return storeImages(seller);
}
