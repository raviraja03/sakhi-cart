import { randomUUID } from 'node:crypto';
import request from 'supertest';
import bcrypt from 'bcryptjs';
import { models } from '../../src/db/models/index.js';
import { clearOutbox } from '../../src/integrations/notifier.js';
import { makeCategory, makeProduct, makeSeller } from './factories.js';

export const PASSWORD = 'Correct-Horse-9!';
const hash = bcrypt.hashSync(PASSWORD, 4);
let counter = 0;
export const uniquePhone = () => `+9198${String(Date.now() % 1e4).padStart(4, '0')}${String(++counter).padStart(4, '0')}`;
export const uniqueEmail = (prefix = 'u') => `${prefix}-${randomUUID().slice(0, 8)}@example.test`;
export const bearer = (token) => ({ Authorization: `Bearer ${token}` });
export { clearOutbox };

const roleCache = new Map();
async function role(code) {
  if (!roleCache.has(code)) roleCache.set(code, (await models.Role.findOne({ where: { code } })).id);
  return roleCache.get(code);
}
export const resetRoleCache = () => roleCache.clear();

/** Inserts an ACTIVE user with the given roles and the shared test password. */
export async function makeAccount({ roles = ['CUSTOMER'], status = 'ACTIVE', email = uniqueEmail(), phone = null, password = PASSWORD, fullName = 'Test Person' } = {}) {
  const user = await models.User.create({
    fullName, email, phone, status, passwordHash: password ? (password === PASSWORD ? hash : bcrypt.hashSync(password, 4)) : null,
    emailVerifiedAt: new Date(),
  });
  for (const code of roles) await models.UserRole.create({ userId: user.id, roleId: await role(code) });
  if (roles.includes('CUSTOMER')) await models.CustomerProfile.create({ userId: user.id });
  return user;
}

export async function makeSellerWithOwner({ status = 'ACTIVE' } = {}) {
  const seller = await makeSeller(
    status === 'ACTIVE' ? {} : { status, verificationStatus: status === 'PENDING' ? 'SUBMITTED' : 'APPROVED', approvedAt: status === 'PENDING' ? null : new Date() },
  );
  const owner = await makeAccount({ roles: ['SELLER_OWNER'], fullName: `Owner of ${seller.displayName}` });
  await models.SellerUser.create({ sellerId: seller.id, userId: owner.id, role: 'OWNER' });
  return { seller, owner };
}

export async function makeStaffMember(seller, permissions = ['seller_products.manage']) {
  const user = await makeAccount({ roles: ['SELLER_STAFF'] });
  await models.SellerUser.create({ sellerId: seller.id, userId: user.id, role: 'STAFF', permissions });
  return user;
}

const PORTAL_PATH = { customer: '/api/v1/auth/login', seller: '/api/v1/auth/seller/login', admin: '/api/v1/auth/admin/login' };

/** Signs in through the real endpoint. Returns an agent (keeps the refresh cookie), the access token and the response. */
export async function signIn(app, portal, user, password = PASSWORD) {
  const agent = request.agent(app);
  const res = await agent.post(PORTAL_PATH[portal]).send({ identifier: user.email ?? user.phone, password });
  if (res.status !== 200) throw new Error(`sign-in as ${user.email} on ${portal} failed: ${res.status} ${JSON.stringify(res.body)}`);
  return { agent, token: res.body.data.accessToken, res, sessionId: (await models.UserSession.findOne({ where: { userId: user.id }, order: [['createdAt', 'DESC']] })).id };
}

/** A multi-seller order for a customer: one parent order, one seller order and item per entry. */
export async function makeOrder(customer, lines) {
  const subtotal = lines.reduce((n, l) => n + l.variant.priceMinor * (l.quantity ?? 1), 0);
  const order = await models.Order.create({ customerId: customer.id, paymentMethod: 'ONLINE', subtotalMinor: subtotal, totalMinor: subtotal, status: 'CONFIRMED', placedAt: new Date() });
  await models.OrderAddress.create({ orderId: order.id, addressType: 'SHIPPING', fullName: 'Ship To', phone: '+919800000000', line1: '1 Road', city: 'Jaipur', state: 'Rajasthan', pincode: '302001' });
  const sellerOrders = new Map();
  for (const { seller, variant, product, quantity = 1 } of lines) {
    let so = sellerOrders.get(seller.id);
    if (!so) {
      so = await models.SellerOrder.create({ orderId: order.id, sellerId: seller.id, subtotalMinor: 0, totalMinor: 0 });
      sellerOrders.set(seller.id, so);
    }
    await models.OrderItem.create({
      orderId: order.id, sellerOrderId: so.id, sellerId: seller.id, productId: product.id, variantId: variant.id,
      titleSnapshot: product.title, skuSnapshot: variant.sku, unitPriceMinor: variant.priceMinor, quantity, lineTotalMinor: variant.priceMinor * quantity,
    });
    const amount = variant.priceMinor * quantity;
    await so.update({ subtotalMinor: so.subtotalMinor + amount, totalMinor: so.totalMinor + amount });
  }
  return { order, sellerOrders: [...sellerOrders.values()] };
}

export async function sellerWithProduct(options = {}) {
  const { seller, owner } = await makeSellerWithOwner(options);
  const category = await makeCategory();
  const made = await makeProduct({ seller, category });
  return { seller, owner, product: made.product, variant: made.variants[0] };
}
