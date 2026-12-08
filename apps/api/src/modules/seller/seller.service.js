import { UniqueConstraintError } from 'sequelize';
import { models, sequelize } from '../../db/models/index.js';
import { ApiError } from '../../utils/ApiError.js';
import { toLimitOffset } from '../../utils/pagination.js';
import { recordAudit } from '../audit/audit.service.js';
import { revokeAllSessions } from '../auth/sessions.service.js';

// Every function below takes `sellerId` from req.seller (derived from the token by requireSeller) and puts it in the
// WHERE clause of every query. Lookups by id therefore return "not found" for another seller's records.

export async function getSellerProfile(sellerId, membership) {
  const seller = await models.Seller.findByPk(sellerId);
  return {
    id: seller.id, displayName: seller.displayName, slug: seller.slug, sellerType: seller.sellerType,
    status: seller.status, verificationStatus: seller.verificationStatus, city: seller.city, state: seller.state,
    myRole: membership.role, myPermissions: membership.permissions,
  };
}

// ---- Staff ----------------------------------------------------------------------------------------------------------
const toStaff = (m) => ({
  userId: m.userId, fullName: m.user?.fullName, email: m.user?.email, phone: m.user?.phone,
  role: m.role, permissions: m.permissions, isActive: m.isActive, createdAt: m.createdAt,
});

export async function listStaff(sellerId) {
  const rows = await models.SellerUser.findAll({ where: { sellerId }, include: [{ model: models.User, as: 'user' }], order: [['createdAt', 'ASC']] });
  return rows.map(toStaff);
}

export async function createStaff(req, input) {
  const sellerId = req.seller.id;
  try {
    return await sequelize.transaction(async (transaction) => {
      const role = await models.Role.findOne({ where: { code: 'SELLER_STAFF' }, transaction });
      const user = await models.User.create(
        { fullName: input.fullName, email: input.email ?? null, phone: input.phone ?? null, status: 'ACTIVE' },
        { transaction },
      );
      await models.UserRole.create({ userId: user.id, roleId: role.id, grantedBy: req.auth.userId }, { transaction });
      const membership = await models.SellerUser.create(
        { sellerId, userId: user.id, role: 'STAFF', permissions: input.permissions }, { transaction },
      );
      await recordAudit(req, { action: 'seller.staff_create', entityType: 'seller_user', entityId: membership.id, after: { sellerId, userId: user.id, permissions: input.permissions } }, { transaction });
      membership.user = user;
      return toStaff(membership);
    });
  } catch (error) {
    if (error instanceof UniqueConstraintError) throw ApiError.conflict('That e-mail address or mobile number is already registered.');
    throw error;
  }
}

export async function updateStaff(req, userId, changes) {
  const sellerId = req.seller.id;
  return sequelize.transaction(async (transaction) => {
    // Scoped by seller AND restricted to STAFF: a seller can never edit another seller's people, or its own owner.
    const membership = await models.SellerUser.findOne({
      where: { sellerId, userId, role: 'STAFF' }, include: [{ model: models.User, as: 'user' }], transaction, lock: { level: transaction.LOCK.UPDATE, of: models.SellerUser },
    });
    if (!membership) throw ApiError.notFound('Staff member not found.');
    const before = { permissions: membership.permissions, isActive: membership.isActive };
    await membership.update(changes, { transaction });
    if (changes.isActive === false) await revokeAllSessions(userId, 'ADMIN', { audiences: ['seller'], transaction });
    await recordAudit(req, { action: 'seller.staff_update', entityType: 'seller_user', entityId: membership.id, before, after: changes }, { transaction });
    return toStaff(membership);
  });
}

// ---- Products -------------------------------------------------------------------------------------------------------
const toProduct = (p) => ({
  id: p.id, slug: p.slug, title: p.title, status: p.status, priceMinor: p.basePriceMinor, currency: p.currency,
  shortDescription: p.shortDescription, moderationNote: p.moderationNote, updatedAt: p.updatedAt,
});

export async function listProducts(sellerId, query) {
  const { rows, count } = await models.Product.findAndCountAll({
    where: { sellerId, ...(query.status && { status: query.status }) },
    order: [['updatedAt', 'DESC'], ['id', 'ASC']],
    ...toLimitOffset(query),
  });
  return { items: rows.map(toProduct), total: count };
}

async function ownProduct(sellerId, id, options = {}) {
  const product = await models.Product.findOne({ where: { id, sellerId }, ...options });
  if (!product) throw ApiError.notFound('Product not found.');
  return product;
}

export async function getProduct(sellerId, id) {
  const product = await ownProduct(sellerId, id, {
    include: [{ model: models.ProductVariant, as: 'productVariants', include: [{ model: models.InventoryItem, as: 'inventoryItem' }] }],
  });
  return {
    ...toProduct(product), description: product.description, careInstructions: product.careInstructions, tags: product.tags,
    variants: product.productVariants.map((v) => ({
      id: v.id, sku: v.sku, title: v.title, priceMinor: v.priceMinor,
      onHand: v.inventoryItem?.onHand ?? 0, reserved: v.inventoryItem?.reserved ?? 0,
    })),
  };
}

export async function updateProduct(req, id, changes) {
  return sequelize.transaction(async (transaction) => {
    const product = await ownProduct(req.seller.id, id, { transaction, lock: transaction.LOCK.UPDATE });
    if (product.status === 'ARCHIVED') throw ApiError.conflict('Archived products cannot be edited.');
    const before = Object.fromEntries(Object.keys(changes).map((k) => [k, product[k]]));
    await product.update(changes, { transaction });
    await recordAudit(req, { action: 'seller.product_update', entityType: 'product', entityId: id, before, after: changes }, { transaction });
    return toProduct(product);
  });
}

// ---- Orders (a seller sees only their own fulfilment group, never other sellers' lines or payment details) ------------
const toSellerOrder = (so) => ({
  id: so.id, orderNumber: so.order?.orderNumber, status: so.status, subtotalMinor: so.subtotalMinor,
  shippingMinor: so.shippingMinor, totalMinor: so.totalMinor, placedAt: so.order?.placedAt, createdAt: so.createdAt,
});

export async function listOrders(sellerId, query) {
  const { rows, count } = await models.SellerOrder.findAndCountAll({
    where: { sellerId, ...(query.status && { status: query.status }) },
    include: [{ model: models.Order, as: 'order', attributes: ['orderNumber', 'placedAt'] }],
    order: [['createdAt', 'DESC'], ['id', 'ASC']],
    ...toLimitOffset(query),
  });
  return { items: rows.map(toSellerOrder), total: count };
}

export async function getOrder(sellerId, id) {
  const sellerOrder = await models.SellerOrder.findOne({
    where: { id, sellerId },
    include: [
      { model: models.Order, as: 'order', attributes: ['id', 'orderNumber', 'placedAt'] },
      { model: models.OrderItem, as: 'orderItems' },
      { model: models.Shipment, as: 'shipments' },
    ],
  });
  if (!sellerOrder) throw ApiError.notFound('Order not found.');
  // Delivery details are needed to fulfil the order; the customer's account, e-mail and payment data are not exposed.
  const shipTo = await models.OrderAddress.findOne({ where: { orderId: sellerOrder.order.id, addressType: 'SHIPPING' } });
  return {
    ...toSellerOrder(sellerOrder),
    items: sellerOrder.orderItems.map((i) => ({
      id: i.id, title: i.titleSnapshot, variant: i.variantTitleSnapshot, sku: i.skuSnapshot, unitPriceMinor: i.unitPriceMinor,
      quantity: i.quantity, lineTotalMinor: i.lineTotalMinor, status: i.status,
    })),
    shipTo: shipTo && { fullName: shipTo.fullName, phone: shipTo.phone, line1: shipTo.line1, line2: shipTo.line2, city: shipTo.city, state: shipTo.state, pincode: shipTo.pincode },
    shipments: sellerOrder.shipments.map((s) => ({ id: s.id, status: s.status, carrier: s.carrier, trackingNumber: s.trackingNumber })),
  };
}
