import { createHash, randomBytes } from 'node:crypto';
import { QueryTypes } from 'sequelize';
import { env } from '../../config/env.js';
import { sequelize } from '../../db/models/index.js';
import { ApiError } from '../../utils/ApiError.js';
import { PUBLIC_FROM, PUBLIC_WHERE, toImage } from '../catalogue/search.service.js';
import { couponProblem, priceOrder } from '../checkout/pricing.js';
import { shippingSettings } from '../checkout/shipping.js';

/**
 * The storefront cart, kept in PostgreSQL.
 *
 * Who owns a cart:
 *  - A signed-in customer (customer access token): their one ACTIVE cart (unique index carts_one_active_per_user).
 *  - A guest: a random 256-bit token in an HttpOnly, SameSite=Strict cookie scoped to /api/v1/cart. Only its SHA-256
 *    hash is stored, so a database leak does not reveal usable cart tokens. Guest carts expire after 30 days without use.
 * After sign-in the browser calls POST /cart/merge: the guest cart's lines are added to the customer's cart and the guest
 * cart is marked MERGED.
 *
 * Prices and stock are never trusted from the browser. Every read revalidates each line against the catalogue:
 * unavailable and out-of-stock lines are flagged and left out of the totals, quantities above what can be bought are
 * reduced, and a price change since the line was added is reported once (then the new price becomes the one "seen").
 * Checkout must re-price again; the cart only informs.
 */

export const CART_COOKIE = 'sc_cart';
const COOKIE_PATH = '/api/v1/cart';
export const GUEST_TTL_DAYS = 30;
export const MAX_LINES = 50;
export const MAX_QUANTITY = 10; // per line, same as the product page; the exact stock count is never published

const select = (sql, replacements, transaction) => sequelize.query(sql, { replacements, transaction, type: QueryTypes.SELECT });
const run = (sql, replacements, transaction) => sequelize.query(sql, { replacements, transaction });
const hashToken = (token) => createHash('sha256').update(token).digest('hex');
const cookieOptions = () => ({ httpOnly: true, secure: env.isProduction, sameSite: 'strict', path: COOKIE_PATH, maxAge: GUEST_TTL_DAYS * 86_400_000 });
const clearCookie = (res) => res.clearCookie(CART_COOKIE, { httpOnly: true, secure: env.isProduction, sameSite: 'strict', path: COOKIE_PATH });

/** The signed-in customer's id, or null for a guest. A seller or admin token cannot hold a shopping cart. */
function customerId(req) {
  if (!req.auth) return null;
  if (req.auth.audience !== 'customer') throw ApiError.forbidden('Sign in to the shop to use the cart.');
  return req.auth.userId;
}

function guestToken(req) {
  const token = req.cookies?.[CART_COOKIE];
  return typeof token === 'string' && /^[A-Za-z0-9_-]{43}$/.test(token) ? token : null;
}

async function findGuestCart(req, transaction) {
  const token = guestToken(req);
  if (!token) return null;
  const [cart] = await select(
    `SELECT id FROM carts WHERE anonymous_token_hash = :hash AND user_id IS NULL AND status = 'ACTIVE' AND (expires_at IS NULL OR expires_at > now())`,
    { hash: hashToken(token) }, transaction,
  );
  return cart ? { id: cart.id, guest: true } : null;
}

async function findCart(req, transaction) {
  const userId = customerId(req);
  if (!userId) return findGuestCart(req, transaction);
  const [cart] = await select("SELECT id FROM carts WHERE user_id = :userId AND status = 'ACTIVE'", { userId }, transaction);
  return cart ? { id: cart.id, guest: false } : null;
}

/** Keeps a guest cart alive while it is used (sliding 30-day expiry, cookie renewed with it). */
async function touchGuest(req, res, cart, transaction) {
  await run(`UPDATE carts SET expires_at = now() + make_interval(days => :days), updated_at = now() WHERE id = :id`, { id: cart.id, days: GUEST_TTL_DAYS }, transaction);
  res.cookie(CART_COOKIE, guestToken(req), cookieOptions());
}

async function ensureCart(req, res, transaction) {
  const found = await findCart(req, transaction);
  if (found) {
    if (found.guest) await touchGuest(req, res, found, transaction);
    return found;
  }
  const userId = customerId(req);
  if (userId) {
    // Two first requests at once must not create two carts: the partial unique index decides, then we read the winner.
    await run(`INSERT INTO carts (user_id) VALUES (:userId) ON CONFLICT (user_id) WHERE status = 'ACTIVE' AND user_id IS NOT NULL DO NOTHING`, { userId }, transaction);
    const [cart] = await select("SELECT id FROM carts WHERE user_id = :userId AND status = 'ACTIVE'", { userId }, transaction);
    return { id: cart.id, guest: false };
  }
  const token = randomBytes(32).toString('base64url');
  const [[cart]] = await run(
    `INSERT INTO carts (anonymous_token_hash, expires_at) VALUES (:hash, now() + make_interval(days => :days)) RETURNING id`,
    { hash: hashToken(token), days: GUEST_TTL_DAYS }, transaction,
  );
  res.cookie(CART_COOKIE, token, cookieOptions());
  return { id: cart.id, guest: true };
}

/** Serialises changes to one cart (row lock), so two quick taps never lose an update. */
const lockCart = (cartId, transaction) => run('SELECT id FROM carts WHERE id = :cartId FOR UPDATE', { cartId }, transaction);

/** How many of a variant one line may hold right now. 0 means it cannot be bought. */
export function maxQuantityFor({ on_hand: onHand, reserved, allow_backorder: backorder, made_to_order: madeToOrder, status }) {
  if (backorder || madeToOrder) return MAX_QUANTITY;
  if (status === 'OUT_OF_STOCK' || onHand === null || onHand === undefined) return 0;
  return Math.max(Math.min(onHand - reserved, MAX_QUANTITY), 0);
}

async function purchasableVariant(variantId, transaction) {
  const [row] = await select(
    `SELECT v.id, v.price_minor, p.status, p.made_to_order, i.on_hand, i.reserved, i.allow_backorder
       ${PUBLIC_FROM}
       JOIN product_variants v ON v.product_id = p.id AND v.is_active
       LEFT JOIN inventory_items i ON i.variant_id = v.id
      WHERE ${PUBLIC_WHERE} AND v.id = :variantId`,
    { variantId }, transaction,
  );
  return row ?? null;
}

/** The cart's coupon, checked against its buyable lines: applied, or kept with the reason it does not apply (yet). */
async function cartCouponFor(cartId, userId, buyable, transaction) {
  const [cart] = await select('SELECT coupon_id FROM carts WHERE id = :cartId', { cartId }, transaction);
  if (!cart?.coupon_id) return { coupon: null, couponView: null };
  const [coupon] = await select('SELECT * FROM coupons WHERE id = :id', { id: cart.coupon_id }, transaction);
  const byUser = userId ? (await select('SELECT count(*)::int AS n FROM coupon_redemptions WHERE coupon_id = :id AND user_id = :userId', { id: cart.coupon_id, userId }, transaction))[0].n : 0;
  const lines = buyable.map((i) => ({ sellerId: i.sellerId, unitPriceMinor: i.priceMinor, quantity: i.quantity }));
  const problem = couponProblem(coupon, lines, { now: new Date(), usage: { total: coupon?.used_count ?? 0, byUser } });
  return { coupon: problem ? null : coupon, couponView: { code: coupon?.code ?? null, applied: !problem, message: problem } };
}

// ---- The revalidated view -------------------------------------------------------------------------------------------

const LINES_SQL = `
  SELECT ci.variant_id, ci.quantity, ci.unit_price_seen_minor,
         v.sku, v.title AS variant_title, v.option_values, v.price_minor, v.compare_at_price_minor,
         p.id AS product_id, p.slug, p.title, p.status, p.made_to_order, p.lead_time_days, p.seller_id,
         s.slug AS seller_slug, s.display_name AS seller_name,
         i.on_hand, i.reserved, i.allow_backorder, i.low_stock_threshold,
         (v.is_active AND s.status = 'ACTIVE' AND c.is_active AND (pc.id IS NULL OR pc.is_active) AND p.status IN ('ACTIVE','OUT_OF_STOCK')) AS is_public,
         (SELECT json_build_object('key', m.object_key, 'small', m.small_key, 'width', m.width, 'height', m.height, 'alt', m.alt_text)
            FROM product_media m WHERE m.product_id = p.id ORDER BY m.is_primary DESC, m.sort_order, m.created_at LIMIT 1) AS image
    FROM cart_items ci
    JOIN product_variants v ON v.id = ci.variant_id
    JOIN products p ON p.id = v.product_id
    JOIN sellers s ON s.id = p.seller_id
    JOIN categories c ON c.id = p.category_id
    LEFT JOIN categories pc ON pc.id = c.parent_id
    LEFT JOIN inventory_items i ON i.variant_id = v.id
   WHERE ci.cart_id = :cartId
   ORDER BY ci.created_at, ci.id`;

const EMPTY = Object.freeze({ items: [], notices: [], totals: { itemCount: 0, lineCount: 0, subtotalMinor: 0, savingsMinor: 0 }, hasIssues: false });

/** Loads the cart, applies the revalidation rules above (persisting reduced quantities and seen prices) and returns it. */
export async function cartView(cartId, transaction, userId = null) {
  if (!cartId) return EMPTY;
  const lines = await select(LINES_SQL, { cartId }, transaction);
  const notices = [];
  const items = [];
  for (const row of lines) {
    const max = row.is_public ? maxQuantityFor(row) : 0;
    const status = !row.is_public ? 'unavailable' : max === 0 ? 'out_of_stock' : 'available';
    let quantity = row.quantity;
    if (status === 'available' && quantity > max) {
      notices.push({ type: 'quantity_reduced', variantId: row.variant_id, title: row.title, from: quantity, to: max });
      quantity = max;
      await run('UPDATE cart_items SET quantity = :max, updated_at = now() WHERE cart_id = :cartId AND variant_id = :variantId', { max, cartId, variantId: row.variant_id }, transaction);
    }
    if (status === 'available' && row.unit_price_seen_minor !== null && row.unit_price_seen_minor !== row.price_minor) {
      notices.push({ type: 'price_changed', variantId: row.variant_id, title: row.title, fromMinor: row.unit_price_seen_minor, toMinor: row.price_minor });
      await run('UPDATE cart_items SET unit_price_seen_minor = :price, updated_at = now() WHERE cart_id = :cartId AND variant_id = :variantId', { price: row.price_minor, cartId, variantId: row.variant_id }, transaction);
    }
    if (status !== 'available') notices.push({ type: status, variantId: row.variant_id, title: row.title });
    const available = row.on_hand === null ? 0 : row.on_hand - row.reserved;
    items.push({
      variantId: row.variant_id,
      productId: row.product_id,
      slug: row.slug,
      title: row.title,
      variantTitle: row.variant_title,
      options: row.option_values ?? {},
      sku: row.sku,
      sellerName: row.seller_name,
      sellerSlug: row.seller_slug,
      image: toImage(row.image),
      priceMinor: row.price_minor,
      compareAtPriceMinor: row.compare_at_price_minor,
      quantity,
      maxQuantity: max,
      status,
      lowStock: status === 'available' && !row.allow_backorder && !row.made_to_order && available <= (row.low_stock_threshold ?? 0),
      madeToOrder: row.made_to_order,
      leadTimeDays: row.lead_time_days,
      lineTotalMinor: row.price_minor * quantity,
      sellerId: row.seller_id,
    });
  }
  const buyable = items.filter((i) => i.status === 'available');
  // The same server pricing as checkout (coupon, shipping estimate); checkout prices again when the order is placed.
  const { coupon, couponView } = await cartCouponFor(cartId, userId, buyable, transaction);
  const pricing = priceOrder({ lines: buyable.map((i) => ({ variantId: i.variantId, sellerId: i.sellerId, unitPriceMinor: i.priceMinor, quantity: i.quantity, gstRateBp: 0 })), coupon, shipping: await shippingSettings() });
  return {
    items: items.map(({ sellerId: _s, ...i }) => i),
    notices,
    coupon: couponView,
    totals: {
      itemCount: buyable.reduce((n, i) => n + i.quantity, 0),
      lineCount: items.length,
      subtotalMinor: pricing.subtotalMinor,
      savingsMinor: buyable.reduce((n, i) => n + (i.compareAtPriceMinor > i.priceMinor ? (i.compareAtPriceMinor - i.priceMinor) * i.quantity : 0), 0),
      discountMinor: pricing.discountMinor,
      shippingMinor: pricing.shippingMinor,
      shippingWaived: pricing.shippingWaived,
      freeShippingFromMinor: pricing.freeShippingFromMinor,
      totalMinor: pricing.totalMinor,
    },
    hasIssues: items.some((i) => i.status !== 'available'),
  };
}

// ---- Operations -------------------------------------------------------------------------------------------------------

export async function getCart(req, res) {
  return sequelize.transaction(async (transaction) => {
    const cart = await findCart(req, transaction);
    if (!cart) return EMPTY;
    if (cart.guest) await touchGuest(req, res, cart, transaction);
    await lockCart(cart.id, transaction);
    return cartView(cart.id, transaction, req.auth?.userId ?? null);
  });
}

/** Adds to a line (or creates it). Returns { status: added | updated | capped, cart }. */
export async function addItem(req, res, { variantId, quantity }) {
  return sequelize.transaction(async (transaction) => {
    const variant = await purchasableVariant(variantId, transaction);
    if (!variant) throw ApiError.notFound('This item is no longer available.');
    const max = maxQuantityFor(variant);
    if (max === 0) throw new ApiError(409, 'OUT_OF_STOCK', 'This item is out of stock right now.');
    const cart = await ensureCart(req, res, transaction);
    await lockCart(cart.id, transaction);
    const [existing] = await select('SELECT quantity FROM cart_items WHERE cart_id = :cartId AND variant_id = :variantId', { cartId: cart.id, variantId }, transaction);
    if (!existing) {
      const [{ count }] = await select('SELECT count(*)::int AS count FROM cart_items WHERE cart_id = :cartId', { cartId: cart.id }, transaction);
      if (count >= MAX_LINES) throw new ApiError(422, 'CART_FULL', `A cart can hold up to ${MAX_LINES} different items.`);
    }
    const wanted = (existing?.quantity ?? 0) + quantity;
    const next = Math.min(wanted, max);
    await run(
      `INSERT INTO cart_items (cart_id, variant_id, quantity, unit_price_seen_minor) VALUES (:cartId, :variantId, :next, :price)
       ON CONFLICT (cart_id, variant_id) DO UPDATE SET quantity = EXCLUDED.quantity, unit_price_seen_minor = EXCLUDED.unit_price_seen_minor, updated_at = now()`,
      { cartId: cart.id, variantId, next, price: variant.price_minor }, transaction,
    );
    await run('UPDATE carts SET updated_at = now() WHERE id = :id', { id: cart.id }, transaction);
    const status = next < wanted ? 'capped' : existing ? 'updated' : 'added';
    return { status, cart: await cartView(cart.id, transaction, req.auth?.userId ?? null) };
  });
}

/** Sets a line's quantity; 0 removes it. Never above what can be bought. */
export async function setQuantity(req, res, variantId, quantity) {
  return sequelize.transaction(async (transaction) => {
    const cart = await findCart(req, transaction);
    if (!cart) throw ApiError.notFound('This item is not in your cart.');
    if (cart.guest) await touchGuest(req, res, cart, transaction);
    await lockCart(cart.id, transaction);
    const [line] = await select('SELECT quantity FROM cart_items WHERE cart_id = :cartId AND variant_id = :variantId', { cartId: cart.id, variantId }, transaction);
    if (!line) throw ApiError.notFound('This item is not in your cart.');
    if (quantity === 0) {
      await run('DELETE FROM cart_items WHERE cart_id = :cartId AND variant_id = :variantId', { cartId: cart.id, variantId }, transaction);
    } else {
      const variant = await purchasableVariant(variantId, transaction);
      const max = variant ? maxQuantityFor(variant) : 0;
      // An unavailable line keeps its quantity (it is flagged and excluded from totals) until the customer removes it.
      if (max > 0) await run('UPDATE cart_items SET quantity = :q, updated_at = now() WHERE cart_id = :cartId AND variant_id = :variantId', { q: Math.min(quantity, max), cartId: cart.id, variantId }, transaction);
    }
    await run('UPDATE carts SET updated_at = now() WHERE id = :id', { id: cart.id }, transaction);
    return cartView(cart.id, transaction, req.auth?.userId ?? null);
  });
}

export async function removeItem(req, res, variantId) {
  return setQuantity(req, res, variantId, 0);
}

export async function clearCart(req) {
  return sequelize.transaction(async (transaction) => {
    const cart = await findCart(req, transaction);
    if (!cart) return EMPTY;
    await lockCart(cart.id, transaction);
    await run('DELETE FROM cart_items WHERE cart_id = :cartId', { cartId: cart.id }, transaction);
    await run(`UPDATE carts SET updated_at = now(), coupon_id = NULL WHERE id = :id`, { id: cart.id }, transaction);
    return EMPTY;
  });
}

/**
 * After sign-in: moves the guest cart (from the cookie) into the customer's cart. Quantities of the same item are added
 * together, then capped by the view's stock rules. Lines beyond the cart limit are dropped and reported.
 */
export async function mergeGuestCart(req, res) {
  const userId = customerId(req);
  if (!userId) throw ApiError.unauthorized('Sign in to keep your cart.');
  const result = await sequelize.transaction(async (transaction) => {
    const guest = await findGuestCart(req, transaction);
    const cart = await ensureCart(req, res, transaction);
    await lockCart(cart.id, transaction);
    if (!guest) return { merged: 0, dropped: 0, cart: await cartView(cart.id, transaction, req.auth?.userId ?? null) };
    await lockCart(guest.id, transaction);
    const guestLines = await select('SELECT variant_id, quantity, unit_price_seen_minor FROM cart_items WHERE cart_id = :id ORDER BY created_at, id', { id: guest.id }, transaction);
    const mine = new Set((await select('SELECT variant_id FROM cart_items WHERE cart_id = :id', { id: cart.id }, transaction)).map((r) => r.variant_id));
    let merged = 0;
    let dropped = 0;
    for (const line of guestLines) {
      if (!mine.has(line.variant_id) && mine.size >= MAX_LINES) {
        dropped += 1;
        continue;
      }
      await run(
        `INSERT INTO cart_items (cart_id, variant_id, quantity, unit_price_seen_minor) VALUES (:cartId, :variantId, :quantity, :seen)
         ON CONFLICT (cart_id, variant_id) DO UPDATE SET quantity = least(cart_items.quantity + EXCLUDED.quantity, ${MAX_QUANTITY}), updated_at = now()`,
        { cartId: cart.id, variantId: line.variant_id, quantity: Math.min(line.quantity, MAX_QUANTITY), seen: line.unit_price_seen_minor }, transaction,
      );
      mine.add(line.variant_id);
      merged += 1;
    }
    await run(`UPDATE carts SET status = 'MERGED', updated_at = now() WHERE id = :id`, { id: guest.id }, transaction);
    await run('UPDATE carts SET updated_at = now() WHERE id = :id', { id: cart.id }, transaction);
    return { merged, dropped, cart: await cartView(cart.id, transaction, req.auth?.userId ?? null) };
  });
  clearCookie(res);
  return result;
}

/** Housekeeping: guest carts past their expiry become ABANDONED. Returns how many. */
export async function abandonExpiredGuestCarts() {
  const [, meta] = await run(`UPDATE carts SET status = 'ABANDONED', updated_at = now() WHERE user_id IS NULL AND status = 'ACTIVE' AND expires_at <= now()`);
  return meta?.rowCount ?? 0;
}

// ---- Coupon --------------------------------------------------------------------------------------------------------------

/** Puts a coupon on the cart after checking it against the cart now. Checked again, under lock, when the order is placed. */
export async function applyCoupon(req, res, code) {
  const [coupon] = await select('SELECT * FROM coupons WHERE upper(code) = :code', { code: code.trim().toUpperCase() });
  if (!coupon) throw new ApiError(422, 'COUPON_INVALID', 'This coupon code is not valid.');
  return sequelize.transaction(async (transaction) => {
    const cart = await ensureCart(req, res, transaction);
    await lockCart(cart.id, transaction);
    const userId = req.auth?.userId ?? null;
    const view = await cartView(cart.id, transaction, userId);
    const buyable = view.items.filter((i) => i.status === 'available').map((i) => ({ sellerId: null, unitPriceMinor: i.priceMinor, quantity: i.quantity, variantId: i.variantId }));
    const sellers = new Map((await select('SELECT v.id, p.seller_id FROM product_variants v JOIN products p ON p.id = v.product_id WHERE v.id IN (:ids)', { ids: buyable.length ? buyable.map((b) => b.variantId) : ['00000000-0000-0000-0000-000000000000'] }, transaction)).map((r) => [r.id, r.seller_id]));
    buyable.forEach((b) => { b.sellerId = sellers.get(b.variantId); });
    const byUser = userId ? (await select('SELECT count(*)::int AS n FROM coupon_redemptions WHERE coupon_id = :id AND user_id = :userId', { id: coupon.id, userId }, transaction))[0].n : 0;
    const problem = couponProblem(coupon, buyable, { now: new Date(), usage: { total: coupon.used_count, byUser } });
    if (problem) throw new ApiError(422, 'COUPON_INVALID', problem);
    await run('UPDATE carts SET coupon_id = :couponId, updated_at = now() WHERE id = :id', { couponId: coupon.id, id: cart.id }, transaction);
    return cartView(cart.id, transaction, userId);
  });
}

export async function removeCoupon(req) {
  return sequelize.transaction(async (transaction) => {
    const cart = await findCart(req, transaction);
    if (!cart) return EMPTY;
    await run('UPDATE carts SET coupon_id = NULL, updated_at = now() WHERE id = :id', { id: cart.id }, transaction);
    return cartView(cart.id, transaction, req.auth?.userId ?? null);
  });
}
