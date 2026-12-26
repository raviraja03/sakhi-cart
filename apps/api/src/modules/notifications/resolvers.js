import { QueryTypes } from 'sequelize';
import { env } from '../../config/env.js';
import { sequelize } from '../../db/models/index.js';

/**
 * Who hears about each event and what their message says. A resolver reads the records inside the caller's
 * transaction and returns { entityType, entityId, recipients }, where a recipient is
 *   { userId | null, name, email, phone, locale, contact, vars, key }
 * `contact` marks someone who is not an account holder (a guest, an enquirer): consent then comes from the form they
 * filled in. `key` makes the message unique (with the event, channel and recipient), so the same change never sends twice.
 */

const select = (sql, replacements, transaction) => sequelize.query(sql, { replacements, transaction, type: QueryTypes.SELECT });
const site = (path) => `${env.messaging.siteUrl}${path}`;
const admin = (path) => (env.messaging.adminUrl ? `${env.messaging.adminUrl}${path}` : '');
const firstName = (full) => String(full ?? '').trim().split(/\s+/)[0] || 'there';
export const money = (minor) => `₹${(Number(minor) / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const day = (d) => new Date(d).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric' });
const when = (d) => new Date(d).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' });
const words = (s) => String(s ?? '').toLowerCase().replace(/_/g, ' ');

const person = (u, vars, key) => ({ userId: u.id, name: firstName(u.full_name), email: u.email, phone: u.phone, locale: u.preferred_locale ?? 'en', contact: false, vars: { name: firstName(u.full_name), ...vars }, key });

/** Active people of a seller: the owner, and staff too when `staff` (orders, products, returns). */
async function sellerPeople(sellerId, { staff }, t) {
  return select(
    `SELECT u.id, u.full_name, u.email, u.phone, u.preferred_locale, s.display_name AS store_name
       FROM seller_users su JOIN users u ON u.id = su.user_id JOIN sellers s ON s.id = su.seller_id
      WHERE su.seller_id = :sellerId AND su.is_active AND u.deleted_at IS NULL AND u.status IN ('ACTIVE','PENDING')
        ${staff ? '' : "AND su.role = 'OWNER'"}
      ORDER BY su.role, u.created_at`,
    { sellerId }, t,
  );
}
const toSeller = (people, vars, key) => people.map((u) => person(u, { storeName: u.store_name, ...vars }, key));

async function giRecipients(productId, key, vars, t, extra = () => ({})) {
  const [p] = await select(
    `SELECT p.id, p.seller_id, p.title, p.slug, pp.id AS claim_id, pp.gi_name FROM products p
       LEFT JOIN product_provenance pp ON pp.product_id = p.id AND pp.provenance_type = 'GI' WHERE p.id = :productId`,
    { productId }, t,
  );
  if (!p) return { recipients: [] };
  const people = await sellerPeople(p.seller_id, { staff: true }, t);
  return {
    entityType: 'product_provenance',
    entityId: p.claim_id ?? productId,
    recipients: toSeller(people, { productTitle: p.title, giUrl: site('/seller/gi-verification'), ...vars, ...extra(p) }, `${productId}:${key}`),
  };
}

/** The customer of an order: their account, or for a guest order the contact details given at checkout. */
async function orderCustomer(orderId, t) {
  const [o] = await select(
    `SELECT o.id, o.order_number, o.customer_id, o.guest_email, o.guest_phone, o.total_minor, u.full_name, u.email, u.phone, u.preferred_locale, u.status AS user_status,
            a.full_name AS ship_name, a.phone AS ship_phone
       FROM orders o LEFT JOIN users u ON u.id = o.customer_id AND u.deleted_at IS NULL
       LEFT JOIN order_addresses a ON a.order_id = o.id AND a.address_type = 'SHIPPING'
      WHERE o.id = :orderId`,
    { orderId }, t,
  );
  if (!o) return null;
  const orderUrl = o.customer_id ? site(`/account/orders/${o.id}`) : site('/track-order');
  const base = { orderNumber: o.order_number, orderUrl };
  const make = (vars, key) => (o.customer_id && o.user_status
    ? person({ id: o.customer_id, full_name: o.full_name, email: o.email, phone: o.phone, preferred_locale: o.preferred_locale }, { ...base, ...vars }, key)
    : { userId: null, name: firstName(o.ship_name), email: o.guest_email, phone: o.guest_phone ?? o.ship_phone, locale: 'en', contact: true, vars: { name: firstName(o.ship_name), ...base, ...vars }, key });
  return { order: { ...o, order_url: orderUrl }, make };
}

const RESOLVERS = {
  async 'account.registered'({ userId }, t) {
    const [u] = await select('SELECT id, full_name, email, phone, preferred_locale FROM users WHERE id = :userId AND deleted_at IS NULL', { userId }, t);
    return { entityType: 'user', entityId: userId, recipients: u ? [person(u, { accountUrl: site('/account') }, userId)] : [] };
  },

  async 'seller.application_received'({ sellerId }, t) {
    const people = await sellerPeople(sellerId, { staff: false }, t);
    const [{ submitted_at: at } = {}] = await select('SELECT submitted_at FROM sellers WHERE id = :sellerId', { sellerId }, t);
    return { entityType: 'seller', entityId: sellerId, recipients: toSeller(people, { applicationUrl: site('/seller/application') }, `${sellerId}:${at ? new Date(at).toISOString() : ''}`) };
  },
  async 'seller.information_requested'({ sellerId, note, key }, t) {
    return { entityType: 'seller', entityId: sellerId, recipients: toSeller(await sellerPeople(sellerId, { staff: false }, t), { note, applicationUrl: site('/seller/application') }, `${sellerId}:${key}`) };
  },
  async 'seller.approved'({ sellerId }, t) {
    return { entityType: 'seller', entityId: sellerId, recipients: toSeller(await sellerPeople(sellerId, { staff: false }, t), { dashboardUrl: site('/seller') }, sellerId) };
  },
  async 'seller.rejected'({ sellerId, reason, key }, t) {
    return { entityType: 'seller', entityId: sellerId, recipients: toSeller(await sellerPeople(sellerId, { staff: false }, t), { reason }, `${sellerId}:${key}`) };
  },

  async 'product.approved'({ productId, key }, t) {
    const [p] = await select('SELECT id, seller_id, title, slug FROM products WHERE id = :productId', { productId }, t);
    if (!p) return { recipients: [] };
    return { entityType: 'product', entityId: productId, recipients: toSeller(await sellerPeople(p.seller_id, { staff: true }, t), { productTitle: p.title, productUrl: site(`/products/${p.slug}`) }, `${productId}:${key}`) };
  },
  async 'product.rejected'({ productId, reason, key }, t) {
    const [p] = await select('SELECT id, seller_id, title FROM products WHERE id = :productId', { productId }, t);
    if (!p) return { recipients: [] };
    return { entityType: 'product', entityId: productId, recipients: toSeller(await sellerPeople(p.seller_id, { staff: true }, t), { productTitle: p.title, reason, editUrl: site(`/seller/products/${productId}`) }, `${productId}:${key}`) };
  },

  // GI tag verification (Phase 5): the seller's people, as for product decisions.
  async 'gi_verification.submitted'({ productId, key }, t) {
    return giRecipients(productId, key, {}, t);
  },
  async 'gi_verification.approved'({ productId, key }, t) {
    return giRecipients(productId, key, {}, t, (p) => ({ giName: p.gi_name ?? 'GI Tag', productUrl: site(`/products/${p.slug}`) }));
  },
  async 'gi_verification.rejected'({ productId, reason, key }, t) {
    return giRecipients(productId, key, { reason }, t);
  },
  async 'gi_verification.correction_requested'({ productId, remarks, key }, t) {
    return giRecipients(productId, key, { remarks }, t);
  },

  async 'order.new_for_seller'({ orderId }, t) {
    const parts = await select(
      `SELECT so.id, so.seller_id, o.order_number, count(i.id)::int AS item_count, coalesce(sum(i.line_total_minor), 0)::bigint AS amount
         FROM seller_orders so JOIN orders o ON o.id = so.order_id JOIN order_items i ON i.seller_order_id = so.id AND i.status = 'ACTIVE'
        WHERE so.order_id = :orderId AND so.status <> 'CANCELLED' GROUP BY so.id, so.seller_id, o.order_number`,
      { orderId }, t,
    );
    const recipients = [];
    for (const so of parts) {
      recipients.push(...toSeller(await sellerPeople(so.seller_id, { staff: true }, t), { orderNumber: so.order_number, itemCount: String(so.item_count), amount: money(so.amount), ordersUrl: site(`/seller/orders/${so.id}`) }, so.id));
    }
    return { entityType: 'order', entityId: orderId, recipients };
  },
  async 'order.confirmed'({ orderId }, t) {
    const c = await orderCustomer(orderId, t);
    if (!c) return { recipients: [] };
    const [{ n }] = await select("SELECT count(*)::int AS n FROM order_items WHERE order_id = :orderId AND status = 'ACTIVE'", { orderId }, t);
    return { entityType: 'order', entityId: orderId, recipients: [c.make({ itemCount: String(n), amount: money(c.order.total_minor) }, orderId)] };
  },
  async 'payment.confirmed'({ paymentId }, t) {
    const [p] = await select('SELECT id, order_id, amount_minor, method FROM payments WHERE id = :paymentId', { paymentId }, t);
    if (!p) return { recipients: [] };
    const c = await orderCustomer(p.order_id, t);
    return { entityType: 'payment', entityId: paymentId, recipients: [c.make({ amount: money(p.amount_minor), paymentMethod: p.method ? words(p.method).replace(/^upi$/, 'UPI') : 'online payment' }, paymentId)] };
  },

  async 'shipment.dispatched'({ shipmentId }, t) {
    const [s] = await select('SELECT id, order_id, carrier, tracking_number, tracking_url FROM shipments WHERE id = :shipmentId', { shipmentId }, t);
    if (!s) return { recipients: [] };
    const c = await orderCustomer(s.order_id, t);
    return { entityType: 'shipment', entityId: shipmentId, recipients: [c.make({ carrier: s.carrier ?? 'our courier partner', trackingNumber: s.tracking_number ?? 'to follow', trackingUrl: s.tracking_url ?? c.order.order_url ?? site('/track-order') }, shipmentId)] };
  },
  async 'shipment.delivery_update'({ shipmentId, status }, t) {
    const [s] = await select('SELECT id, order_id, carrier, tracking_number FROM shipments WHERE id = :shipmentId', { shipmentId }, t);
    if (!s) return { recipients: [] };
    const text = { OUT_FOR_DELIVERY: 'out for delivery', DELIVERED: 'delivered', DELIVERY_FAILED: 'not delivered yet: the courier could not complete delivery and will try again', RTO_INITIATED: 'being returned to the seller', RTO_DELIVERED: 'back with the seller' }[status] ?? words(status);
    const c = await orderCustomer(s.order_id, t);
    return { entityType: 'shipment', entityId: shipmentId, recipients: [c.make({ status: text, carrier: s.carrier ?? 'our courier partner', trackingNumber: s.tracking_number ?? '-' }, `${shipmentId}:${status}`)] };
  },

  async 'order.cancelled'({ orderId, itemIds, reason, refundMinor = 0, key }, t) {
    const c = await orderCustomer(orderId, t);
    if (!c) return { recipients: [] };
    const items = await select(`SELECT title_snapshot FROM order_items WHERE order_id = :orderId ${itemIds?.length ? 'AND id IN (:itemIds)' : "AND status = 'CANCELLED'"} ORDER BY title_snapshot`, { orderId, itemIds: itemIds ?? [] }, t);
    const refundNote = refundMinor > 0 ? `Your refund of ${money(refundMinor)} has been started; we will tell you when it is complete.` : 'Nothing was charged for these items.';
    return { entityType: 'order', entityId: orderId, recipients: [c.make({ items: items.map((i) => i.title_snapshot).join(', ') || 'your order', reason: reason ?? 'Cancelled', refundNote }, `${orderId}:${key ?? 'all'}`)] };
  },
  async 'order.cancelled_for_seller'({ orderId, itemIds, reason, key }, t) {
    const items = await select(
      `SELECT i.title_snapshot, i.seller_id, i.seller_order_id, o.order_number FROM order_items i JOIN orders o ON o.id = i.order_id
        WHERE i.order_id = :orderId ${itemIds?.length ? 'AND i.id IN (:itemIds)' : "AND i.status = 'CANCELLED'"} ORDER BY i.title_snapshot`,
      { orderId, itemIds: itemIds ?? [] }, t,
    );
    const recipients = [];
    for (const sellerId of [...new Set(items.map((i) => i.seller_id))]) {
      const mine = items.filter((i) => i.seller_id === sellerId);
      recipients.push(...toSeller(await sellerPeople(sellerId, { staff: true }, t), { orderNumber: mine[0].order_number, items: mine.map((i) => i.title_snapshot).join(', '), reason: reason ?? 'Cancelled', ordersUrl: site(`/seller/orders/${mine[0].seller_order_id}`) }, `${orderId}:${sellerId}:${key ?? 'all'}`));
    }
    return { entityType: 'order', entityId: orderId, recipients };
  },

  async 'return.updated'({ returnId, status, note }, t) {
    const [r] = await select('SELECT r.id, r.return_number, r.order_id, i.title_snapshot FROM return_requests r JOIN order_items i ON i.id = r.order_item_id WHERE r.id = :returnId', { returnId }, t);
    if (!r) return { recipients: [] };
    const c = await orderCustomer(r.order_id, t);
    return { entityType: 'return', entityId: returnId, recipients: [c.make({ returnNumber: r.return_number, item: r.title_snapshot, status: words(status), note: note ?? '' }, `${returnId}:${status}`)] };
  },
  async 'return.requested_for_seller'({ returnId }, t) {
    const [r] = await select(
      `SELECT r.id, r.return_number, r.seller_id, r.reason_code, i.title_snapshot, o.order_number FROM return_requests r JOIN order_items i ON i.id = r.order_item_id
         JOIN orders o ON o.id = r.order_id WHERE r.id = :returnId`, { returnId }, t,
    );
    if (!r) return { recipients: [] };
    return { entityType: 'return', entityId: returnId, recipients: toSeller(await sellerPeople(r.seller_id, { staff: true }, t), { returnNumber: r.return_number, orderNumber: r.order_number, item: r.title_snapshot, reason: words(r.reason_code), returnsUrl: site('/seller/returns') }, returnId) };
  },

  async 'refund.updated'({ refundId, status }, t) {
    const [r] = await select('SELECT id, order_id, amount_minor, failure_reason FROM refunds WHERE id = :refundId', { refundId }, t);
    if (!r) return { recipients: [] };
    const c = await orderCustomer(r.order_id, t);
    const text = { APPROVED: 'started', PROCESSING: 'started', COMPLETED: 'completed', FAILED: 'delayed', REJECTED: 'not approved' }[status] ?? words(status);
    const note = {
      COMPLETED: 'It can take 5 to 7 working days to show in your account, depending on your bank.',
      FAILED: 'Our finance team is looking into it and will contact you.',
      REJECTED: 'Please contact us if you have any questions.',
    }[status] ?? 'We will tell you when it is complete.';
    return { entityType: 'refund', entityId: refundId, recipients: [c.make({ amount: money(r.amount_minor), status: text, note }, `${refundId}:${status === 'PROCESSING' ? 'APPROVED' : status}`)] };
  },

  async 'settlement.updated'({ settlementId, status, reference = '', key }, t) {
    const [s] = await select('SELECT id, settlement_number, seller_id, net_minor, period_start, period_end FROM seller_settlements WHERE id = :settlementId', { settlementId }, t);
    if (!s) return { recipients: [] };
    const text = { APPROVED: 'approved and will be paid soon', PAID: 'paid', FAILED: 'delayed: the bank transfer did not go through, and our team will send it again' }[status] ?? words(status);
    return {
      entityType: 'seller_settlement', entityId: settlementId,
      recipients: toSeller(await sellerPeople(s.seller_id, { staff: false }, t), {
        settlementNumber: s.settlement_number, amount: money(s.net_minor), status: text, period: `${day(s.period_start)} to ${day(s.period_end)}`, reference, earningsUrl: site('/seller/earnings'),
      }, `${settlementId}:${status}:${key ?? ''}`),
    };
  },

  async 'support.ticket_created'({ ticketId }, t) {
    const [k] = await select(
      `SELECT k.id, k.ticket_number, k.subject, k.user_id, k.requester_name, k.requester_email, k.requester_phone, u.full_name, u.email, u.phone, u.preferred_locale
         FROM support_tickets k LEFT JOIN users u ON u.id = k.user_id AND u.deleted_at IS NULL WHERE k.id = :ticketId`, { ticketId }, t,
    );
    if (!k) return { recipients: [] };
    return { entityType: 'support_ticket', entityId: ticketId, recipients: [ticketPerson(k, { ticketNumber: k.ticket_number, subject: k.subject }, ticketId)] };
  },
  async 'support.agent_replied'({ ticketId, messageId }, t) {
    const [k] = await select(
      `SELECT k.id, k.ticket_number, k.subject, k.user_id, k.requester_name, k.requester_email, k.requester_phone, u.full_name, u.email, u.phone, u.preferred_locale, m.body
         FROM support_tickets k LEFT JOIN users u ON u.id = k.user_id AND u.deleted_at IS NULL JOIN support_messages m ON m.id = :messageId AND m.ticket_id = k.id
        WHERE k.id = :ticketId`, { ticketId, messageId }, t,
    );
    if (!k) return { recipients: [] };
    const reply = k.body.length > 400 ? `${k.body.slice(0, 397)}...` : k.body;
    return { entityType: 'support_ticket', entityId: ticketId, recipients: [ticketPerson(k, { ticketNumber: k.ticket_number, subject: k.subject, reply }, messageId)] };
  },

  async 'enquiry.received'({ enquiryId }, t) {
    const [e] = await select('SELECT id, name, company, email, phone FROM enquiries WHERE id = :enquiryId', { enquiryId }, t);
    if (!e) return { recipients: [] };
    const vars = { name: firstName(e.name), reference: `ENQ-${e.id.slice(0, 8).toUpperCase()}`, company: e.company ?? 'your organisation' };
    return { entityType: 'enquiry', entityId: enquiryId, recipients: [{ userId: null, name: vars.name, email: e.email, phone: e.phone, locale: 'en', contact: true, vars, key: enquiryId }] };
  },
  async 'enquiry.follow_up_due'({ enquiryId }, t) {
    const [e] = await select(
      `SELECT e.id, e.name, e.company, e.follow_up_at, u.id AS user_id, u.full_name, u.email, u.phone, u.preferred_locale
         FROM enquiries e JOIN users u ON u.id = e.assigned_to AND u.deleted_at IS NULL WHERE e.id = :enquiryId`, { enquiryId }, t,
    );
    if (!e) return { recipients: [] };
    return {
      entityType: 'enquiry', entityId: enquiryId,
      recipients: [person({ id: e.user_id, full_name: e.full_name, email: e.email, phone: e.phone, preferred_locale: e.preferred_locale }, {
        reference: `ENQ-${e.id.slice(0, 8).toUpperCase()}`, company: e.company ?? e.name, contactName: e.name, followUpAt: when(e.follow_up_at), enquiryUrl: admin(`/enquiries/${e.id}`),
      }, `${enquiryId}:${new Date(e.follow_up_at).toISOString()}`)],
    };
  },
};

/** The requester of a ticket: their account when they have one, otherwise the contact details on the ticket. */
function ticketPerson(k, vars, key) {
  const ticketUrl = k.user_id ? site(`/account/support/${k.id}`) : site('/contact');
  if (k.user_id && k.full_name) return person({ id: k.user_id, full_name: k.full_name, email: k.email ?? k.requester_email, phone: k.phone ?? k.requester_phone, preferred_locale: k.preferred_locale }, { ...vars, ticketUrl }, key);
  return { userId: null, name: firstName(k.requester_name), email: k.requester_email, phone: k.requester_phone, locale: 'en', contact: true, vars: { name: firstName(k.requester_name), ...vars, ticketUrl }, key };
}

export function resolverFor(code) {
  return RESOLVERS[code] ?? null;
}
export const RESOLVED_EVENTS = Object.keys(RESOLVERS);
