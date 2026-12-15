import { models, sequelize } from '../../db/models/index.js';
import { ApiError } from '../../utils/ApiError.js';
import { recordAudit } from '../audit/audit.service.js';
import { revokeAllSessions } from '../auth/sessions.service.js';
import { like, one, page, rows } from './shared.js';

/**
 * Customers: accounts holding the CUSTOMER role. Staff accounts are managed in Settings, never here. Opening a customer's
 * profile is recorded in the audit log because it shows personal data.
 */
const CUSTOMER_FROM = `
  FROM users u
  JOIN user_roles ur ON ur.user_id = u.id JOIN roles r ON r.id = ur.role_id AND r.code = 'CUSTOMER'
  LEFT JOIN LATERAL (
    SELECT count(*)::int AS orders, coalesce(sum(total_minor) FILTER (WHERE status <> 'CANCELLED'), 0)::bigint AS spent, max(placed_at) AS last_order_at
      FROM orders o WHERE o.customer_id = u.id AND o.placed_at IS NOT NULL
  ) s ON true`;

const SORTS = {
  newest: 'u.created_at DESC, u.id',
  orders: 's.orders DESC, u.created_at DESC, u.id',
  spend: 's.spent DESC, u.created_at DESC, u.id',
  recent: 's.last_order_at DESC NULLS LAST, u.id',
};

const toCustomer = (c) => ({
  id: c.id, fullName: c.full_name, email: c.email, phone: c.phone, status: c.status, createdAt: c.created_at, lastLoginAt: c.last_login_at,
  orderCount: c.orders, totalSpentMinor: Number(c.spent), lastOrderAt: c.last_order_at,
});

export function listCustomers({ q, status, hasOrders, sort, page: p, pageSize }) {
  const where = ["u.status <> 'DELETED'"];
  const replacements = {};
  if (q) { where.push('(u.full_name ILIKE :like OR u.email ILIKE :like OR u.phone LIKE :like)'); replacements.like = like(q); }
  if (status) { where.splice(0, 1, 'u.status = :status'); replacements.status = status; }
  if (hasOrders === true) where.push('s.orders > 0');
  if (hasOrders === false) where.push('s.orders = 0');
  return page('u.id, u.full_name, u.email, u.phone, u.status, u.created_at, u.last_login_at, s.orders, s.spent, s.last_order_at', CUSTOMER_FROM, where, replacements, {
    page: p, pageSize, orderBy: SORTS[sort] ?? SORTS.newest, map: toCustomer,
  });
}

async function customerOr404(id, transaction) {
  const row = await one(`SELECT u.id, u.full_name, u.email, u.phone, u.status, u.created_at, u.last_login_at, u.email_verified_at, u.phone_verified_at, s.orders, s.spent, s.last_order_at ${CUSTOMER_FROM} WHERE u.id = :id`, { id }, transaction);
  if (!row) throw ApiError.notFound('Customer not found.');
  return row;
}

export async function getCustomer(req, id) {
  const c = await customerOr404(id);
  const [profile, addresses, statuses, tickets, returnsCount] = await Promise.all([
    models.CustomerProfile.findByPk(id),
    models.Address.findAll({ where: { userId: id }, order: [['isDefault', 'DESC'], ['createdAt', 'ASC']] }),
    rows("SELECT status, count(*)::int AS n FROM orders WHERE customer_id = :id AND placed_at IS NOT NULL GROUP BY status", { id }),
    one("SELECT count(*) FILTER (WHERE status NOT IN ('RESOLVED','CLOSED'))::int AS open, count(*)::int AS total FROM support_tickets WHERE user_id = :id", { id }),
    one('SELECT count(*)::int AS n FROM return_requests WHERE customer_id = :id', { id }),
  ]);
  await recordAudit(req, { action: 'customer.view', entityType: 'user', entityId: id });
  return {
    ...toCustomer(c),
    emailVerified: Boolean(c.email_verified_at),
    phoneVerified: Boolean(c.phone_verified_at),
    marketingConsent: profile?.marketingConsent ?? false,
    whatsappConsent: profile?.whatsappConsent ?? false,
    addresses: addresses.map((a) => ({ id: a.id, label: a.label, fullName: a.fullName, phone: a.phone, line1: a.line1, line2: a.line2, landmark: a.landmark, city: a.city, state: a.state, pincode: a.pincode, isDefault: a.isDefault })),
    ordersByStatus: Object.fromEntries(statuses.map((s) => [s.status, s.n])),
    tickets: { open: tickets.open, total: tickets.total },
    returns: returnsCount.n,
  };
}

export async function customerOrders(id, { page: p, pageSize }) {
  await customerOr404(id);
  return page(
    'o.id, o.order_number, o.status, o.payment_status, o.payment_method, o.total_minor, o.placed_at, (SELECT count(*)::int FROM order_items i WHERE i.order_id = o.id) AS items',
    'FROM orders o', ['o.customer_id = :id', 'o.placed_at IS NOT NULL'], { id },
    {
      page: p, pageSize, orderBy: 'o.placed_at DESC, o.id',
      map: (o) => ({ id: o.id, orderNumber: o.order_number, status: o.status, paymentStatus: o.payment_status, paymentMethod: o.payment_method, totalMinor: o.total_minor, placedAt: o.placed_at, items: o.items }),
    },
  );
}

/** Suspends or reactivates a customer account. Suspension signs the customer out everywhere. Staff accounts are refused. */
export async function setCustomerStatus(req, id, { status, reason }) {
  return sequelize.transaction(async (transaction) => {
    await customerOr404(id, transaction);
    const user = await models.User.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
    const [{ staff }] = await rows("SELECT count(*)::int AS staff FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = :id AND r.scope = 'PLATFORM'", { id }, transaction);
    if (staff) throw ApiError.forbidden('This account belongs to a staff member. Manage it in Settings.');
    if (user.status === status) throw ApiError.conflict(`The account is already ${status.toLowerCase()}.`);
    const before = user.status;
    await user.update({ status }, { transaction });
    if (status === 'SUSPENDED') await revokeAllSessions(id, 'USER_SUSPENDED', { transaction });
    await recordAudit(req, { action: status === 'SUSPENDED' ? 'customer.suspend' : 'customer.reactivate', entityType: 'user', entityId: id, before: { status: before }, after: { status, reason } }, { transaction });
    return { id, status };
  });
}
