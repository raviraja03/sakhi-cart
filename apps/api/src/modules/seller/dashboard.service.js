import { models } from '../../db/models/index.js';
import { mediaUrl } from '../../integrations/mediaStore.js';
import { listInventory } from '../catalogue/inventory.service.js';
import { one, rows } from '../backoffice/shared.js';
import { earningsSummary } from './earnings.service.js';
import { listOrders, statusCounts } from './fulfilment.service.js';
import { runSellerReport } from './reports.service.js';

/**
 * The seller's home screen. Each section is included only when the member's role allows it: order figures need
 * seller_orders.manage, product figures seller_products.manage, stock seller_inventory.manage, and money (sales, payouts)
 * seller_finance.view (owners). `todo` lists what needs attention, most urgent first.
 */

const today = () => new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10); // India date
const daysBefore = (date, n) => new Date(Date.parse(date) - n * 86_400_000).toISOString().slice(0, 10);

export async function sellerDashboard(seller) {
  const can = (p) => seller.permissions.includes(p);
  const s = await models.Seller.findByPk(seller.id, { attributes: ['displayName', 'status', 'sellerType', 'logoKey', 'slug'] });
  const result = {
    seller: { displayName: s.displayName, slug: s.slug, sellerType: s.sellerType, status: s.status, logoUrl: mediaUrl(s.logoKey), role: seller.role },
    orders: null, products: null, stock: null, sales: null, todo: [],
  };

  const jobs = [];
  if (can('seller_orders.manage')) {
    jobs.push((async () => {
      const [counts, recent, returns] = await Promise.all([
        statusCounts(seller.id),
        listOrders(seller.id, { status: 'OPEN', page: 1, pageSize: 5 }),
        one(`SELECT count(*) FILTER (WHERE status = 'REQUESTED')::int AS requested, count(*) FILTER (WHERE status IN ('APPROVED','RECEIVED'))::int AS in_progress
               FROM return_requests WHERE seller_id = :sellerId`, { sellerId: seller.id }),
      ]);
      const c = (k) => counts[k] ?? 0;
      result.orders = {
        total: Object.values(counts).reduce((a, b) => a + b, 0),
        new: c('PENDING'), confirmed: c('ACCEPTED'), readyToShip: c('PACKED'), dispatched: c('SHIPPED'), delivered: c('DELIVERED'), cancelled: c('CANCELLED'),
        pending: c('PENDING') + c('ACCEPTED') + c('PACKED'),
        completed: c('DELIVERED'),
        returnsToReview: returns.requested, returnsInProgress: returns.in_progress,
        recent: recent.items,
      };
    })());
  }
  if (can('seller_products.manage')) {
    jobs.push((async () => {
      const list = await rows('SELECT status, count(*)::int AS n FROM products WHERE seller_id = :sellerId GROUP BY status', { sellerId: seller.id });
      const c = Object.fromEntries(list.map((x) => [x.status, x.n]));
      const n = (k) => c[k] ?? 0;
      result.products = {
        total: list.filter((x) => x.status !== 'ARCHIVED').reduce((a, x) => a + x.n, 0),
        active: n('ACTIVE'), outOfStock: n('OUT_OF_STOCK'), inReview: n('PENDING_REVIEW'), changesNeeded: n('REJECTED'), drafts: n('DRAFT'),
        approved: n('APPROVED'), offSale: n('INACTIVE'),
      };
    })());
  }
  if (can('seller_inventory.manage')) {
    jobs.push((async () => {
      const low = await listInventory(seller.id, { lowStock: true, page: 1, pageSize: 5 });
      result.stock = { lowStockCount: low.total, lowStock: low.items };
    })());
  }
  if (can('seller_finance.view')) {
    jobs.push((async () => {
      const to = today();
      const from = daysBefore(to, 29);
      const [earnings, last30] = await Promise.all([earningsSummary(seller.id), runSellerReport(seller, 'sales', { from, to })]);
      result.sales = {
        totalSalesMinor: earnings.grossSalesMinor - earnings.refundAdjustmentsMinor,
        grossSalesMinor: earnings.grossSalesMinor,
        pendingPayoutMinor: earnings.pendingSettlementMinor,
        paidOutMinor: earnings.paidOutMinor,
        bank: earnings.bank,
        last30Days: {
          from, to,
          totalMinor: last30.totals.net ?? 0,
          orders: last30.rows.reduce((a, r) => a + r.orders, 0),
          days: last30.rows.map((r) => ({ date: r.date, salesMinor: r.net, orders: r.orders })),
        },
      };
    })());
  }
  await Promise.all(jobs);

  const todo = [];
  if (result.orders?.new) todo.push({ key: 'new-orders', count: result.orders.new, to: '/seller/orders?status=PENDING' });
  if (result.orders?.returnsToReview) todo.push({ key: 'returns', count: result.orders.returnsToReview, to: '/seller/returns?status=REQUESTED' });
  if (result.orders?.readyToShip) todo.push({ key: 'ready-to-ship', count: result.orders.readyToShip, to: '/seller/orders?status=PACKED' });
  if (result.products?.changesNeeded) todo.push({ key: 'changes-needed', count: result.products.changesNeeded, to: '/seller/products?status=REJECTED' });
  if (result.stock?.lowStockCount) todo.push({ key: 'low-stock', count: result.stock.lowStockCount, to: '/seller/inventory?lowStock=true' });
  if (result.sales && result.sales.bank?.verificationStatus && result.sales.bank.verificationStatus !== 'VERIFIED') todo.push({ key: 'bank', count: 1, to: '/seller/profile' });
  if (result.sales && !result.sales.bank) todo.push({ key: 'bank-missing', count: 1, to: '/seller/profile' });
  result.todo = todo;
  return result;
}
