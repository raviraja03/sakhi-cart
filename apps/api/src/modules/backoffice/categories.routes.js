import { Router } from 'express';
import { models, sequelize } from '../../db/models/index.js';
import { mediaUrl } from '../../integrations/mediaStore.js';
import { requirePermission } from '../../middleware/authorize.js';
import { validate } from '../../middleware/validate.js';
import { ApiError } from '../../utils/ApiError.js';
import { ok } from '../../utils/response.js';
import { recordAudit } from '../audit/audit.service.js';
import { imageUpload, removePublicImage, storePublicImage } from './images.js';
import { idParams } from './shared.js';

/** Category images (the rest of category management is in modules/catalogue/taxonomy.service.js). */
export const categoriesRouter = Router();
const manage = requirePermission('categories.manage');

async function setImage(req, id, key) {
  return sequelize.transaction(async (transaction) => {
    const category = await models.Category.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
    if (!category) throw ApiError.notFound('Category not found.');
    const previous = category.imageKey;
    await category.update({ imageKey: key }, { transaction });
    await recordAudit(req, { action: key ? 'category.image_set' : 'category.image_remove', entityType: 'category', entityId: id, before: { imageKey: previous }, after: { imageKey: key } }, { transaction });
    return { previous, category };
  });
}

categoriesRouter.post('/admin/categories/:id/image', manage, imageUpload, validate({ params: idParams }), async (req, res) => {
  if (!(await models.Category.count({ where: { id: req.valid.params.id } }))) throw ApiError.notFound('Category not found.');
  const stored = await storePublicImage('categories', req.valid.params.id, req.file.buffer);
  try {
    const { previous } = await setImage(req, req.valid.params.id, stored.key);
    await removePublicImage(previous);
  } catch (error) {
    await removePublicImage(stored.key);
    throw error;
  }
  ok(req, res, { imageKey: stored.key, imageUrl: mediaUrl(stored.key), width: stored.width, height: stored.height }, {}, 201);
});

categoriesRouter.delete('/admin/categories/:id/image', manage, validate({ params: idParams }), async (req, res) => {
  const { previous } = await setImage(req, req.valid.params.id, null);
  await removePublicImage(previous);
  ok(req, res, { imageKey: null, imageUrl: null });
});
