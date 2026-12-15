import { ApiError } from '../../utils/ApiError.js';
import { TIMEZONE } from './dashboard.service.js';
import { one, rows } from './shared.js';

/**
 * Seller performance for the admin seller page, from orders, products, returns and stock. "Sales" counts the seller's
 * items in placed, non-cancelled orders (order_items, before tax); "dispatch time" is order placed to shipment shipped.
 */
export async function sellerPerformance(sellerId, { days }) {
  const seller = await one('SELECT id, display_name FROM sellers WHERE id = :sellerId', { sellerId });
  if (!seller) throw ApiError.notFound('Seller not found.');
  const p = { sellerId, days, tz: TIMEZONE };
  const since = `(date_trunc('day', now() AT TIME ZONE :tz) - make_interval(days => :days - 1)) AT TIME ZONE :tz`;
  const [orders, products, returns, dispatch, top] = await Promise.all([
    one(
      `SELECT count(DISTINCT so.id)::int AS orders,
              count(DISTINCT so.id) FILTER (WHERE so.status = 'CANCELLED')::int AS cancelled,
              count(DISTINCT so.id) FILTER (WHERE so.status = 'DELIVERED')::int AS delivered,
              coalesce(sum(i.line_total_minor) FILTER (WHERE i.status = 'ACTIVE' AND so.status <> 'CANCELLED'), 0)::bigint AS sales,
              coalesce(sum(i.quantity) FILTER (WHERE i.status = 'ACTIVE' AND so.status <> 'CANCELLED'), 0)::int AS units
         FROM seller_orders so JOIN orders o ON o.id = so.order_id JOIN order_items i ON i.seller_order_id = so.id
        WHERE so.seller_id = :sellerId AND o.placed_at >= ${since}`,
      p,
    ),
    one(
      `SELECT count(*) FILTER (WHERE status = 'ACTIVE')::int AS active, count(*) FILTER (WHERE status = 'OUT_OF_STOCK')::int AS out_of_stock,
              count(*) FILTER (WHERE status = 'PENDING_REVIEW')::int AS in_review, count(*) FILTER (WHERE status <> 'ARCHIVED')::int AS total,
              (SELECT count(*)::int FROM product_variants v JOIN products p2 ON p2.id = v.product_id JOIN inventory_items inv ON inv.variant_id = v.id
                WHERE p2.seller_id = :sellerId AND p2.status IN ('ACTIVE','OUT_OF_STOCK') AND v.is_active AND NOT inv.allow_backorder
                  AND inv.on_hand - inv.reserved <= inv.low_stock_threshold) AS low_stock
         FROM products WHERE seller_id = :sellerId`,
      p,
    ),
    one(`SELECT count(*)::int AS returns FROM return_requests WHERE seller_id = :sellerId AND created_at >= ${since}`, p),
    one(
      `SELECT round(avg(extract(epoch FROM (s.shipped_at - o.placed_at)) / 3600)::numeric, 1) AS hours
         FROM shipments s JOIN orders o ON o.id = s.order_id WHERE s.seller_id = :sellerId AND s.shipped_at IS NOT NULL AND o.placed_at >= ${since}`,
      p,
    ),
    rows(
      `SELECT i.product_id, max(i.title_snapshot) AS title, sum(i.quantity)::int AS units, sum(i.line_total_minor)::bigint AS sales
         FROM order_items i JOIN orders o ON o.id = i.order_id
        WHERE i.seller_id = :sellerId AND i.status = 'ACTIVE' AND o.status <> 'CANCELLED' AND o.placed_at >= ${since}
        GROUP BY i.product_id ORDER BY sales DESC LIMIT 5`,
      p,
    ),
  ]);
  return {
    period: { days, timezone: TIMEZONE },
    orders: orders.orders,
    deliveredOrders: orders.delivered,
    cancelledOrders: orders.cancelled,
    cancellationRate: orders.orders ? Math.round((orders.cancelled / orders.orders) * 1000) / 10 : 0,
    salesMinor: Number(orders.sales),
    unitsSold: orders.units,
    returns: returns.returns,
    returnRate: orders.orders ? Math.round((returns.returns / orders.orders) * 1000) / 10 : 0,
    averageDispatchHours: dispatch.hours === null ? null : Number(dispatch.hours),
    products: { active: products.active, outOfStock: products.out_of_stock, inReview: products.in_review, total: products.total, lowStockVariants: products.low_stock },
    topProducts: top.map((t) => ({ productId: t.product_id, title: t.title, units: t.units, salesMinor: Number(t.sales) })),
  };
}
