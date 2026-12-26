import { QueryTypes } from 'sequelize';
import { sequelize } from '../../db/models/index.js';

/**
 * Admin dashboard figures, computed from the database on every request (no cached or hard-coded numbers).
 * Each section is returned only when the user holds a permission that covers it, so a support agent never receives sales.
 *
 * Definitions (also in docs/ADMIN_PANEL.md):
 *  - Sales: total value of orders PLACED in the period that are not cancelled (placed_at, Asia/Kolkata days).
 *  - Refunded: completed refunds in the period. Net sales = sales - refunded.
 *  - Customers: accounts holding the CUSTOMER role and not deleted.
 */
export const TIMEZONE = 'Asia/Kolkata';
const one = async (sql, replacements) => (await sequelize.query(sql, { replacements, type: QueryTypes.SELECT }))[0];
const many = (sql, replacements) => sequelize.query(sql, { replacements, type: QueryTypes.SELECT });
const has = (auth, ...codes) => codes.some((c) => auth.permissions.includes(c));

/** Period boundaries: the last `days` whole days in India time, including today. */
export function periodFor(days) {
  return { days, tz: TIMEZONE };
}
const PERIOD = `(date_trunc('day', now() AT TIME ZONE :tz) - make_interval(days => :days - 1)) AT TIME ZONE :tz`;

async function sales(p) {
  const [totals, trend] = await Promise.all([
    one(
      `SELECT
         coalesce(sum(total_minor) FILTER (WHERE placed_at >= ${PERIOD} AND status <> 'CANCELLED'), 0)::bigint AS sales,
         count(*) FILTER (WHERE placed_at >= ${PERIOD})::int AS orders,
         count(*) FILTER (WHERE placed_at >= ${PERIOD} AND status = 'CANCELLED')::int AS cancelled,
         coalesce(sum(total_minor) FILTER (WHERE status <> 'CANCELLED'), 0)::bigint AS lifetime_sales,
         count(*) FILTER (WHERE placed_at IS NOT NULL)::int AS lifetime_orders,
         count(*) FILTER (WHERE status IN ('CONFIRMED','PROCESSING'))::int AS to_fulfil,
         coalesce((SELECT sum(amount_minor) FROM refunds WHERE status = 'COMPLETED' AND completed_at >= ${PERIOD}), 0)::bigint AS refunded
         FROM orders WHERE placed_at IS NOT NULL`,
      p,
    ),
    many(
      `SELECT to_char(d.day, 'YYYY-MM-DD') AS date,
              coalesce(sum(o.total_minor) FILTER (WHERE o.status <> 'CANCELLED'), 0)::bigint AS sales,
              count(o.id)::int AS orders
         FROM generate_series(date_trunc('day', now() AT TIME ZONE :tz) - make_interval(days => :days - 1),
                              date_trunc('day', now() AT TIME ZONE :tz), interval '1 day') AS d(day)
         LEFT JOIN orders o ON o.placed_at >= ${PERIOD} AND date_trunc('day', o.placed_at AT TIME ZONE :tz) = d.day
        GROUP BY d.day ORDER BY d.day`,
      p,
    ),
  ]);
  return {
    salesMinor: Number(totals.sales),
    refundedMinor: Number(totals.refunded),
    netSalesMinor: Number(totals.sales) - Number(totals.refunded),
    orders: totals.orders,
    cancelledOrders: totals.cancelled,
    ordersToFulfil: totals.to_fulfil,
    lifetimeSalesMinor: Number(totals.lifetime_sales),
    lifetimeOrders: totals.lifetime_orders,
    averageOrderMinor: totals.orders ? Math.round(Number(totals.sales) / Math.max(totals.orders - totals.cancelled, 1)) : 0,
    trend: trend.map((t) => ({ date: t.date, salesMinor: Number(t.sales), orders: t.orders })),
  };
}

async function returns(p) {
  const row = await one(
    `SELECT count(*) FILTER (WHERE created_at >= ${PERIOD})::int AS requested,
            count(*) FILTER (WHERE status IN ('REQUESTED','APPROVED','RECEIVED'))::int AS open,
            (SELECT count(*)::int FROM refunds WHERE status IN ('REQUESTED','APPROVED','PROCESSING')) AS refunds_pending
       FROM return_requests`,
    p,
  );
  return { returnsRequested: row.requested, openReturns: row.open, refundsPending: row.refunds_pending };
}

async function customers(p) {
  const row = await one(
    `SELECT count(DISTINCT u.id)::int AS total,
            count(DISTINCT u.id) FILTER (WHERE u.created_at >= ${PERIOD})::int AS new_in_period
       FROM users u JOIN user_roles ur ON ur.user_id = u.id JOIN roles r ON r.id = ur.role_id AND r.code = 'CUSTOMER'
      WHERE u.status <> 'DELETED'`,
    p,
  );
  return { totalCustomers: row.total, newCustomers: row.new_in_period };
}

async function sellers() {
  const row = await one(
    `SELECT count(*) FILTER (WHERE status = 'ACTIVE')::int AS active,
            count(*) FILTER (WHERE verification_status IN ('SUBMITTED','UNDER_REVIEW'))::int AS pending,
            count(*) FILTER (WHERE status = 'SUSPENDED')::int AS suspended
       FROM sellers`,
  );
  return { activeSellers: row.active, pendingApplications: row.pending, suspendedSellers: row.suspended };
}

async function products() {
  const row = await one(
    `SELECT count(*) FILTER (WHERE status = 'ACTIVE')::int AS active,
            count(*) FILTER (WHERE status = 'OUT_OF_STOCK')::int AS out_of_stock,
            count(*) FILTER (WHERE status = 'PENDING_REVIEW')::int AS pending,
            (SELECT count(*)::int FROM product_provenance WHERE verification_status IN ('PENDING','UNDER_REVIEW')) AS pending_claims
       FROM products`,
  );
  return { activeProducts: row.active, outOfStockProducts: row.out_of_stock, pendingProducts: row.pending, pendingClaims: row.pending_claims };
}

async function service() {
  const row = await one(
    `SELECT (SELECT count(*)::int FROM support_tickets WHERE status IN ('OPEN','PENDING_INTERNAL')) AS open_tickets,
            (SELECT count(*)::int FROM enquiries WHERE status = 'NEW') AS new_enquiries,
            (SELECT count(*)::int FROM enquiries WHERE follow_up_at <= now() AND status NOT IN ('WON','LOST','CLOSED','SPAM')) AS follow_ups_due`,
  );
  return { openTickets: row.open_tickets, newEnquiries: row.new_enquiries, followUpsDue: row.follow_ups_due };
}

async function activity() {
  const rows = await many(
    `SELECT a.id, a.action, a.entity_type, a.entity_id, a.created_at, u.full_name AS actor
       FROM audit_logs a LEFT JOIN users u ON u.id = a.actor_user_id
      WHERE a.action NOT LIKE 'auth.%'
      ORDER BY a.created_at DESC, a.id DESC LIMIT 15`,
  );
  return rows.map((r) => ({ id: r.id, action: r.action, entityType: r.entity_type, entityId: r.entity_id, at: r.created_at, actor: r.actor ?? 'System' }));
}

export async function getDashboard(auth, { days }) {
  const p = periodFor(days);
  const [s, r, c, sl, pr, sv, act] = await Promise.all([
    has(auth, 'reports.view') ? sales(p) : null, // business totals: reports.view, not just the right to look up an order
    has(auth, 'orders.view', 'refunds.approve') ? returns(p) : null,
    has(auth, 'customers.view') ? customers(p) : null,
    has(auth, 'sellers.view') ? sellers() : null,
    has(auth, 'products.view') ? products() : null,
    has(auth, 'support.handle', 'enquiries.manage') ? service() : null,
    has(auth, 'audit.view') ? activity() : null,
  ]);
  return { period: { days, timezone: TIMEZONE }, sales: s, returns: r, customers: c, sellers: sl, products: pr, service: sv, recentActivity: act };
}
