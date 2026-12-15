import { UniqueConstraintError } from 'sequelize';
import { models, sequelize } from '../../db/models/index.js';
import { ApiError } from '../../utils/ApiError.js';
import { recordAudit } from '../audit/audit.service.js';
import { slugify } from '../auth/normalize.js';
import { searchProducts } from './search.service.js';
import { rows } from './shared.js';

/**
 * Curated collections (merchandising). MANUAL collections list products in a chosen order; RULE collections store
 * storefront filters (e.g. { filters: { identity: ['gi'] }, sort: 'popularity' }) and always show whatever matches now.
 * `showOnHomepage` and `homepageRank` decide which collections the homepage shows and in what order.
 */

const FIELDS = ['title', 'slug', 'description', 'collectionType', 'rule', 'sortOrder', 'isActive', 'showOnHomepage', 'homepageRank'];

async function view(collection) {
  const preview = await searchProducts({ collection: collection.slug, page: 1, pageSize: 1, facets: false }).catch(() => ({ total: 0 }));
  const manual = collection.collectionType === 'MANUAL'
    ? await rows(
      `SELECT p.id, p.title, p.slug, p.status, cp.sort_order FROM collection_products cp JOIN products p ON p.id = cp.product_id
        WHERE cp.collection_id = :id ORDER BY cp.sort_order, p.title`,
      { id: collection.id },
    )
    : [];
  return {
    id: collection.id, slug: collection.slug, title: collection.title, description: collection.description,
    collectionType: collection.collectionType, rule: collection.rule, sortOrder: collection.sortOrder, isActive: collection.isActive,
    showOnHomepage: collection.showOnHomepage, homepageRank: collection.homepageRank,
    visibleProductCount: collection.isActive ? preview.total : 0,
    products: manual.map((p) => ({ id: p.id, title: p.title, slug: p.slug, status: p.status })),
    updatedAt: collection.updatedAt,
  };
}

export async function list() {
  const collections = await models.Collection.findAll({ order: [['showOnHomepage', 'DESC'], ['homepageRank', 'ASC'], ['sortOrder', 'ASC'], ['title', 'ASC']] });
  return Promise.all(collections.map(view));
}

async function find(id, transaction) {
  const collection = await models.Collection.findByPk(id, { transaction, ...(transaction && { lock: transaction.LOCK.UPDATE }) });
  if (!collection) throw ApiError.notFound('Collection not found.');
  return collection;
}

export const get = async (id) => view(await find(id));

function checkRule(values) {
  if (values.collectionType === 'RULE' && !values.rule?.filters) throw ApiError.validation({ rule: 'A rule collection needs at least one filter.' });
}

export async function create(req, input) {
  const values = Object.fromEntries(FIELDS.filter((f) => input[f] !== undefined).map((f) => [f, input[f]]));
  values.slug = input.slug ?? slugify(input.title);
  values.collectionType ??= 'MANUAL';
  checkRule(values);
  try {
    const collection = await sequelize.transaction(async (transaction) => {
      const created = await models.Collection.create(values, { transaction });
      await recordAudit(req, { action: 'collection.create', entityType: 'collection', entityId: created.id, after: values }, { transaction });
      return created;
    });
    return view(collection);
  } catch (error) {
    if (error instanceof UniqueConstraintError) throw ApiError.validation({ slug: 'Another collection already uses this web address.' });
    throw error;
  }
}

export async function update(req, id, input) {
  try {
    const collection = await sequelize.transaction(async (transaction) => {
      const found = await find(id, transaction);
      const changes = Object.fromEntries(FIELDS.filter((f) => input[f] !== undefined).map((f) => [f, input[f]]));
      checkRule({ collectionType: changes.collectionType ?? found.collectionType, rule: changes.rule ?? found.rule });
      const before = Object.fromEntries(Object.keys(changes).map((k) => [k, found[k]]));
      await found.update(changes, { transaction });
      await recordAudit(req, { action: 'collection.update', entityType: 'collection', entityId: id, before, after: changes }, { transaction });
      return found;
    });
    return view(collection);
  } catch (error) {
    if (error instanceof UniqueConstraintError) throw ApiError.validation({ slug: 'Another collection already uses this web address.' });
    throw error;
  }
}

export async function remove(req, id) {
  await sequelize.transaction(async (transaction) => {
    const collection = await find(id, transaction);
    await collection.destroy({ transaction });
    await recordAudit(req, { action: 'collection.delete', entityType: 'collection', entityId: id, before: { slug: collection.slug, title: collection.title } }, { transaction });
  });
  return { deleted: true };
}

/** Replaces the products of a MANUAL collection, in the given order. Archived products cannot be added. */
export async function setProducts(req, id, productIds) {
  const collection = await sequelize.transaction(async (transaction) => {
    const found = await find(id, transaction);
    if (found.collectionType !== 'MANUAL') throw ApiError.conflict('Products are chosen by the rule in this collection; switch it to MANUAL to pick them.');
    if (new Set(productIds).size !== productIds.length) throw ApiError.validation({ productIds: 'A product can appear only once.' });
    const products = productIds.length ? await models.Product.findAll({ where: { id: productIds }, attributes: ['id', 'status'], transaction }) : [];
    const missing = productIds.filter((pid) => !products.some((p) => p.id === pid));
    if (missing.length) throw ApiError.validation({ productIds: `Unknown products: ${missing.join(', ')}` });
    if (products.some((p) => p.status === 'ARCHIVED')) throw ApiError.validation({ productIds: 'Archived products cannot be added.' });
    await models.CollectionProduct.destroy({ where: { collectionId: id }, transaction });
    await models.CollectionProduct.bulkCreate(productIds.map((productId, index) => ({ collectionId: id, productId, sortOrder: index })), { transaction });
    await recordAudit(req, { action: 'collection.products', entityType: 'collection', entityId: id, after: { productIds } }, { transaction });
    return found;
  });
  return view(collection);
}
