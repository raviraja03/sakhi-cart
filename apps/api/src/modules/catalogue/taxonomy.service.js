import { DatabaseError, UniqueConstraintError } from 'sequelize';
import { models, sequelize } from '../../db/models/index.js';
import { ApiError } from '../../utils/ApiError.js';
import { mediaUrl } from '../../integrations/mediaStore.js';
import { recordAudit } from '../audit/audit.service.js';
import { slugify } from '../auth/normalize.js';
import { rows } from './shared.js';

/**
 * Administration of the classification the catalogue is built on: categories (two levels: category and subcategory),
 * crafts and regions. A record that is in use is never deleted (deactivate it instead), so products, sellers and links
 * keep pointing at something real.
 */

const KINDS = {
  category: {
    model: () => models.Category,
    entity: 'category',
    fields: ['name', 'slug', 'description', 'parentId', 'sortOrder', 'isActive', 'gstRateBp'],
    label: 'Category',
    usage: `SELECT
              (SELECT count(*)::int FROM products WHERE category_id = :id) AS products,
              (SELECT count(*)::int FROM products WHERE category_id = :id AND status IN ('ACTIVE','OUT_OF_STOCK')) AS on_sale,
              (SELECT count(*)::int FROM categories WHERE parent_id = :id) AS children,
              (SELECT count(*)::int FROM seller_categories WHERE category_id = :id) AS sellers`,
  },
  craft: {
    model: () => models.Craft,
    entity: 'craft',
    fields: ['name', 'slug', 'description', 'primaryRegionId', 'sortOrder', 'isActive'],
    label: 'Craft',
    usage: `SELECT (SELECT count(*)::int FROM products WHERE craft_id = :id) AS products,
                   (SELECT count(*)::int FROM products WHERE craft_id = :id AND status IN ('ACTIVE','OUT_OF_STOCK')) AS on_sale`,
  },
  region: {
    model: () => models.Region,
    entity: 'region',
    fields: ['name', 'slug', 'description', 'regionType', 'sortOrder', 'isActive'],
    label: 'Region',
    usage: `SELECT (SELECT count(*)::int FROM products WHERE region_id = :id) AS products,
                   (SELECT count(*)::int FROM products WHERE region_id = :id AND status IN ('ACTIVE','OUT_OF_STOCK')) AS on_sale,
                   (SELECT count(*)::int FROM sellers WHERE region_id = :id) AS sellers,
                   (SELECT count(*)::int FROM crafts WHERE primary_region_id = :id) AS crafts,
                   (SELECT count(*)::int FROM districts WHERE region_id = :id) AS districts`,
  },
};

const usageOf = async (kind, id, transaction) => (await rows(KINDS[kind].usage, { id }, transaction))[0];
const inUse = (usage) => Object.entries(usage).some(([k, n]) => k !== 'on_sale' && n > 0);

const toRecord = (record) => {
  const plain = record.get({ plain: true });
  const out = Object.fromEntries(Object.entries(plain).filter(([k]) => !['createdAt', 'updatedAt'].includes(k)));
  if ('imageKey' in plain) out.imageUrl = mediaUrl(plain.imageKey);
  return out;
};

function mapDbError(error, label) {
  if (error instanceof UniqueConstraintError) return ApiError.validation({ slug: `Another ${label.toLowerCase()} already uses this web address.` });
  if (error instanceof DatabaseError && error.parent?.constraint === 'categories_two_levels') return ApiError.validation({ parentId: error.parent.message });
  return error;
}

export async function list(kind) {
  const { model } = KINDS[kind];
  const records = await model().findAll({ order: [['sortOrder', 'ASC'], ['name', 'ASC']] });
  const counts = await rows(
    kind === 'category'
      ? `SELECT c.id, count(p.id)::int AS products, count(p.id) FILTER (WHERE p.status IN ('ACTIVE','OUT_OF_STOCK'))::int AS on_sale
           FROM categories c LEFT JOIN products p ON p.category_id = c.id GROUP BY c.id`
      : `SELECT x.id, count(p.id)::int AS products, count(p.id) FILTER (WHERE p.status IN ('ACTIVE','OUT_OF_STOCK'))::int AS on_sale
           FROM ${kind === 'craft' ? 'crafts' : 'regions'} x LEFT JOIN products p ON p.${kind}_id = x.id GROUP BY x.id`,
  );
  const byId = new Map(counts.map((c) => [c.id, c]));
  const items = records.map((r) => ({ ...toRecord(r), productCount: byId.get(r.id)?.products ?? 0, onSaleCount: byId.get(r.id)?.on_sale ?? 0 }));
  if (kind !== 'category') return items;
  // Categories as a tree; counts of a category include its subcategories' products.
  return items
    .filter((c) => !c.parentId)
    .map((c) => {
      const children = items.filter((s) => s.parentId === c.id);
      return {
        ...c,
        productCount: c.productCount + children.reduce((n, s) => n + s.productCount, 0),
        onSaleCount: c.onSaleCount + children.reduce((n, s) => n + s.onSaleCount, 0),
        subcategories: children,
      };
    });
}

export async function create(req, kind, input) {
  const { model, entity, fields, label } = KINDS[kind];
  try {
    return await sequelize.transaction(async (transaction) => {
      if (kind === 'category' && input.parentId) {
        const parent = await models.Category.findByPk(input.parentId, { transaction });
        if (!parent) throw ApiError.validation({ parentId: 'Choose an existing category.' });
      }
      const values = Object.fromEntries(fields.filter((f) => input[f] !== undefined).map((f) => [f, input[f]]));
      values.slug = input.slug ?? slugify(kind === 'category' && input.parentId ? `${(await models.Category.findByPk(input.parentId, { transaction })).slug}-${input.name}` : input.name);
      const record = await model().create(values, { transaction });
      await recordAudit(req, { action: `${entity}.create`, entityType: entity, entityId: record.id, after: values }, { transaction });
      return toRecord(record);
    });
  } catch (error) {
    throw mapDbError(error, label);
  }
}

export async function update(req, kind, id, input) {
  const { model, entity, fields, label } = KINDS[kind];
  try {
    return await sequelize.transaction(async (transaction) => {
      const record = await model().findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
      if (!record) throw ApiError.notFound(`${label} not found.`);
      if (kind === 'category' && input.parentId === id) throw ApiError.validation({ parentId: 'A category cannot be its own parent.' });
      if (input.isActive === false && record.isActive) {
        const usage = await usageOf(kind, id, transaction);
        if (usage.on_sale > 0) {
          throw new ApiError(409, 'IN_USE', `${usage.on_sale} products on sale use this ${label.toLowerCase()}. Move them or take them off sale before hiding it.`, { details: usage });
        }
        if (kind === 'category') {
          const [{ live }] = await rows(
            "SELECT count(*)::int AS live FROM products p JOIN categories c ON c.id = p.category_id WHERE c.parent_id = :id AND p.status IN ('ACTIVE','OUT_OF_STOCK')",
            { id },
            transaction,
          );
          if (live > 0) throw new ApiError(409, 'IN_USE', `${live} products on sale are in its subcategories. Move them first.`);
        }
      }
      const changes = Object.fromEntries(fields.filter((f) => input[f] !== undefined).map((f) => [f, input[f]]));
      const before = Object.fromEntries(Object.keys(changes).map((k) => [k, record[k]]));
      await record.update(changes, { transaction });
      await recordAudit(req, { action: `${entity}.update`, entityType: entity, entityId: id, before, after: changes }, { transaction });
      return toRecord(record);
    });
  } catch (error) {
    throw mapDbError(error, label);
  }
}

export async function remove(req, kind, id) {
  const { model, entity, label } = KINDS[kind];
  return sequelize.transaction(async (transaction) => {
    const record = await model().findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
    if (!record) throw ApiError.notFound(`${label} not found.`);
    const usage = await usageOf(kind, id, transaction);
    if (inUse(usage)) {
      throw new ApiError(409, 'IN_USE', `This ${label.toLowerCase()} is in use, so it cannot be deleted. Hide it instead (set it inactive).`, { details: usage });
    }
    await record.destroy({ transaction });
    await recordAudit(req, { action: `${entity}.delete`, entityType: entity, entityId: id, before: toRecord(record) }, { transaction });
    return { deleted: true };
  });
}
