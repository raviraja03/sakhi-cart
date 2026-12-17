import { ApiError } from '../../utils/ApiError.js';
import { rows } from '../backoffice/shared.js';

/**
 * Reports for one seller over a date range (India time), on screen (JSON, money in paise) and as CSV (money in rupees).
 * Every query is limited to `seller_id = :sellerId` from the signed-in membership. Customer names and contact details
 * are never in a report; the orders report shows only the delivery city and state.
 */
export const SELLER_EXPORT_LIMIT = 20_000;
const SOLD = `o.status <> 'PENDING_PAYMENT' AND NOT (o.status = 'CANCELLED' AND o.payment_status IN ('PENDING','FAILED'))`;
const inPeriod = (col) => `${col} >= (CAST(:from AS timestamp) AT TIME ZONE 'Asia/Kolkata') AND ${col} < ((CAST(:to AS timestamp) + interval '1 day') AT TIME ZONE 'Asia/Kolkata')`;

export const SELLER_REPORTS = {
  sales: {
    title: 'Sales by day',
    permission: 'seller_finance.view',
    columns: [['date', 'Date'], ['orders', 'Orders'], ['units', 'Items sold'], ['gross', 'Sales', 'money'], ['cancelled', 'Cancelled', 'money'], ['net', 'Sales after cancellations', 'money']],
    sql: `WITH sold AS (
            SELECT date_trunc('day', o.placed_at AT TIME ZONE 'Asia/Kolkata') AS day, i.order_id, i.quantity, i.line_total_minor, i.status
              FROM order_items i JOIN orders o ON o.id = i.order_id
             WHERE i.seller_id = :sellerId AND ${SOLD} AND ${inPeriod('o.placed_at')})
          SELECT to_char(d.day, 'YYYY-MM-DD') AS date, count(DISTINCT s.order_id)::int AS orders,
                 coalesce(sum(s.quantity) FILTER (WHERE s.status <> 'CANCELLED'), 0)::int AS units,
                 coalesce(sum(s.line_total_minor), 0)::bigint AS gross,
                 coalesce(sum(s.line_total_minor) FILTER (WHERE s.status = 'CANCELLED'), 0)::bigint AS cancelled
            FROM generate_series(CAST(:from AS timestamp), CAST(:to AS timestamp), interval '1 day') AS d(day)
            LEFT JOIN sold s ON s.day = d.day
           GROUP BY d.day ORDER BY d.day`,
    map: (r) => ({ ...r, net: Number(r.gross) - Number(r.cancelled) }),
  },
  products: {
    title: 'Product performance',
    permission: 'seller_finance.view',
    columns: [['title', 'Product'], ['status', 'Status'], ['orders', 'Orders'], ['units', 'Items sold'], ['sales', 'Sales', 'money'], ['cancelledUnits', 'Items cancelled'], ['returnedUnits', 'Items returned'], ['available', 'In stock now']],
    sql: `SELECT p.title, p.status,
                 count(DISTINCT i.order_id) FILTER (WHERE i.status <> 'CANCELLED')::int AS orders,
                 coalesce(sum(i.quantity) FILTER (WHERE i.status <> 'CANCELLED'), 0)::int AS units,
                 coalesce(sum(i.line_total_minor) FILTER (WHERE i.status <> 'CANCELLED'), 0)::bigint AS sales,
                 coalesce(sum(i.quantity) FILTER (WHERE i.status = 'CANCELLED'), 0)::int AS "cancelledUnits",
                 (SELECT coalesce(sum(rr.quantity), 0) FROM return_requests rr JOIN order_items ri ON ri.id = rr.order_item_id
                   WHERE rr.seller_id = :sellerId AND ri.product_id = p.id AND rr.status NOT IN ('REJECTED') AND ${inPeriod('rr.created_at')})::int AS "returnedUnits",
                 (SELECT coalesce(sum(greatest(inv.on_hand - inv.reserved, 0)), 0) FROM product_variants v JOIN inventory_items inv ON inv.variant_id = v.id
                   WHERE v.product_id = p.id AND v.is_active)::int AS available
            FROM products p
            LEFT JOIN (order_items i JOIN orders o ON o.id = i.order_id AND ${SOLD} AND ${inPeriod('o.placed_at')})
                   ON i.product_id = p.id AND i.seller_id = :sellerId
           WHERE p.seller_id = :sellerId
           GROUP BY p.id, p.title, p.status
          HAVING p.status <> 'ARCHIVED' OR count(i.id) > 0
           ORDER BY sales DESC, units DESC, p.title`,
  },
  orders: {
    title: 'Orders',
    permission: 'seller_orders.manage',
    columns: [['orderNumber', 'Order'], ['placed', 'Placed on'], ['status', 'Status'], ['items', 'Items'], ['units', 'Units'], ['value', 'Order value', 'money'],
      ['city', 'Delivery city'], ['state', 'Delivery state'], ['courier', 'Courier'], ['tracking', 'Tracking number'], ['dispatched', 'Dispatched on'], ['delivered', 'Delivered on']],
    sql: `SELECT o.order_number AS "orderNumber", to_char(o.placed_at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD') AS placed, so.status,
                 (SELECT count(*) FROM order_items i WHERE i.seller_order_id = so.id AND i.status <> 'CANCELLED')::int AS items,
                 (SELECT coalesce(sum(i.quantity), 0) FROM order_items i WHERE i.seller_order_id = so.id AND i.status <> 'CANCELLED')::int AS units,
                 so.total_minor AS value, a.city, a.state, sh.carrier AS courier, sh.tracking_number AS tracking,
                 to_char(sh.shipped_at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD') AS dispatched, to_char(sh.delivered_at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD') AS delivered
            FROM seller_orders so JOIN orders o ON o.id = so.order_id
            LEFT JOIN order_addresses a ON a.order_id = o.id AND a.address_type = 'SHIPPING'
            LEFT JOIN LATERAL (SELECT carrier, tracking_number, shipped_at, delivered_at FROM shipments s
                                WHERE s.seller_order_id = so.id AND s.status <> 'CANCELLED' ORDER BY s.created_at DESC LIMIT 1) sh ON true
           WHERE so.seller_id = :sellerId AND ${SOLD} AND ${inPeriod('o.placed_at')}
           ORDER BY o.placed_at DESC`,
  },
};

/** Which reports this member can open. */
export const sellerReportList = (permissions) =>
  Object.entries(SELLER_REPORTS).filter(([, r]) => permissions.includes(r.permission)).map(([key, r]) => ({ key, title: r.title }));

export async function runSellerReport(seller, key, { from, to }) {
  const report = SELLER_REPORTS[key];
  if (!seller.permissions.includes(report.permission)) throw ApiError.forbidden('Your role cannot open this report.');
  if ((Date.parse(to) - Date.parse(from)) / 86_400_000 > 366) throw ApiError.validation({ to: 'Choose a period of at most one year.' });
  let data = (await rows(`${report.sql} LIMIT ${SELLER_EXPORT_LIMIT + 1}`, { from, to, sellerId: seller.id })).map(report.map ?? ((r) => r));
  const truncated = data.length > SELLER_EXPORT_LIMIT;
  data = data.slice(0, SELLER_EXPORT_LIMIT).map((r) => Object.fromEntries(report.columns.map(([k, , type]) => [k, type === 'money' ? Number(r[k] ?? 0) : r[k] ?? null])));
  const numeric = report.columns.filter(([k, , t], i) => i > 0 && (t === 'money' || (data.length > 0 && data.every((r) => typeof r[k] === 'number'))));
  const totals = Object.fromEntries(numeric.map(([k]) => [k, data.reduce((n, r) => n + Number(r[k] || 0), 0)]));
  return { key, title: report.title, period: { from, to, timezone: 'Asia/Kolkata' }, columns: report.columns.map(([k, l, t]) => ({ key: k, label: l, type: t ?? 'text' })), rows: data, totals, truncated };
}
