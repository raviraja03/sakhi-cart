import ExcelJS from 'exceljs';
import { ApiError } from '../../utils/ApiError.js';
import { reconciliation } from './finance.service.js';
import { rows } from './shared.js';

/**
 * Reports for a date range (India time). Each report is one SQL query and a column list; the same rows feed the screen
 * (JSON) and the downloads (CSV, XLSX). Money columns are rupees in exports (two decimals) and paise in JSON.
 * Exports are capped at EXPORT_LIMIT rows; the response says when a report was cut.
 */
export const EXPORT_LIMIT = 50_000;
const inPeriod = (col) => `${col} >= (CAST(:from AS timestamp) AT TIME ZONE 'Asia/Kolkata') AND ${col} < ((CAST(:to AS timestamp) + interval '1 day') AT TIME ZONE 'Asia/Kolkata')`;

const REPORTS = {
  sales: {
    title: 'Sales by day',
    permission: 'reports.view',
    columns: [['date', 'Date'], ['orders', 'Orders'], ['cancelled', 'Cancelled'], ['gross', 'Order value', 'money'], ['discounts', 'Discounts', 'money'], ['shipping', 'Shipping charged', 'money'], ['refunds', 'Refunds completed', 'money'], ['net', 'Net sales', 'money']],
    sql: `SELECT to_char(d.day, 'YYYY-MM-DD') AS date,
                 count(o.id)::int AS orders, count(o.id) FILTER (WHERE o.status = 'CANCELLED')::int AS cancelled,
                 coalesce(sum(o.total_minor) FILTER (WHERE o.status <> 'CANCELLED'), 0)::bigint AS gross,
                 coalesce(sum(o.discount_minor) FILTER (WHERE o.status <> 'CANCELLED'), 0)::bigint AS discounts,
                 coalesce(sum(o.shipping_minor) FILTER (WHERE o.status <> 'CANCELLED'), 0)::bigint AS shipping,
                 coalesce((SELECT sum(r.amount_minor) FROM refunds r WHERE r.status = 'COMPLETED' AND date_trunc('day', r.completed_at AT TIME ZONE 'Asia/Kolkata') = d.day), 0)::bigint AS refunds
            FROM generate_series(CAST(:from AS timestamp), CAST(:to AS timestamp), interval '1 day') AS d(day)
            LEFT JOIN orders o ON o.placed_at IS NOT NULL AND date_trunc('day', o.placed_at AT TIME ZONE 'Asia/Kolkata') = d.day
           GROUP BY d.day ORDER BY d.day`,
    map: (r) => ({ ...r, net: Number(r.gross) - Number(r.refunds) }),
  },
  products: {
    title: 'Product performance',
    permission: 'reports.view',
    columns: [['title', 'Product'], ['seller', 'Seller'], ['status', 'Status'], ['units', 'Units sold'], ['revenue', 'Revenue', 'money'], ['orders', 'Orders'], ['returns', 'Units returned'], ['available', 'In stock now']],
    sql: `SELECT p.title, s.display_name AS seller, p.status,
                 coalesce(sum(i.quantity) FILTER (WHERE i.status <> 'CANCELLED' AND o.status <> 'CANCELLED'), 0)::int AS units,
                 coalesce(sum(i.line_total_minor) FILTER (WHERE i.status <> 'CANCELLED' AND o.status <> 'CANCELLED'), 0)::bigint AS revenue,
                 count(DISTINCT o.id) FILTER (WHERE o.status <> 'CANCELLED')::int AS orders,
                 (SELECT coalesce(sum(rr.quantity), 0) FROM return_requests rr JOIN order_items ri ON ri.id = rr.order_item_id WHERE ri.product_id = p.id AND rr.status <> 'REJECTED' AND ${inPeriod('rr.created_at')})::int AS returns,
                 (SELECT coalesce(sum(greatest(inv.on_hand - inv.reserved, 0)), 0) FROM product_variants v JOIN inventory_items inv ON inv.variant_id = v.id WHERE v.product_id = p.id AND v.is_active)::int AS available
            FROM products p JOIN sellers s ON s.id = p.seller_id
            LEFT JOIN order_items i ON i.product_id = p.id
            LEFT JOIN orders o ON o.id = i.order_id AND ${inPeriod('o.placed_at')}
           WHERE p.status <> 'DRAFT'
           GROUP BY p.id, s.display_name
          HAVING count(o.id) > 0 OR p.status IN ('ACTIVE','OUT_OF_STOCK')
           ORDER BY revenue DESC, p.title`,
  },
  sellers: {
    title: 'Seller performance',
    permission: 'reports.view',
    columns: [['seller', 'Seller'], ['status', 'Account'], ['orders', 'Orders'], ['cancelled', 'Cancelled'], ['units', 'Units sold'], ['sales', 'Sales', 'money'], ['commission', 'Commission', 'money'], ['returns', 'Returns'], ['products', 'Products on sale']],
    sql: `SELECT s.display_name AS seller, s.status,
                 count(DISTINCT so.id)::int AS orders, count(DISTINCT so.id) FILTER (WHERE so.status = 'CANCELLED')::int AS cancelled,
                 coalesce(sum(i.quantity) FILTER (WHERE i.status = 'ACTIVE' AND so.status <> 'CANCELLED'), 0)::int AS units,
                 coalesce(sum(i.line_total_minor) FILTER (WHERE i.status = 'ACTIVE' AND so.status <> 'CANCELLED'), 0)::bigint AS sales,
                 (SELECT coalesce(sum(e.commission_minor), 0) FROM commission_entries e WHERE e.seller_id = s.id AND e.status <> 'VOID' AND ${inPeriod('e.earned_at')})::bigint AS commission,
                 (SELECT count(*) FROM return_requests rr WHERE rr.seller_id = s.id AND ${inPeriod('rr.created_at')})::int AS returns,
                 (SELECT count(*) FROM products p WHERE p.seller_id = s.id AND p.status IN ('ACTIVE','OUT_OF_STOCK'))::int AS products
            FROM sellers s
            LEFT JOIN seller_orders so ON so.seller_id = s.id AND EXISTS (SELECT 1 FROM orders o WHERE o.id = so.order_id AND ${inPeriod('o.placed_at')})
            LEFT JOIN order_items i ON i.seller_order_id = so.id
           WHERE s.verification_status = 'APPROVED'
           GROUP BY s.id ORDER BY sales DESC, s.display_name`,
  },
  orders: {
    title: 'Orders',
    permission: 'reports.view',
    columns: [['orderNumber', 'Order'], ['placedAt', 'Placed (IST)'], ['customer', 'Customer'], ['email', 'E-mail'], ['state', 'Ship to state'], ['status', 'Status'], ['paymentStatus', 'Payment'], ['paymentMethod', 'Method'],
      ['items', 'Items'], ['subtotal', 'Subtotal', 'money'], ['discount', 'Discount', 'money'], ['shipping', 'Shipping', 'money'], ['tax', 'Tax', 'money'], ['total', 'Total', 'money'], ['refunded', 'Refunded', 'money']],
    sql: `SELECT o.order_number AS "orderNumber", to_char(o.placed_at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD HH24:MI') AS "placedAt",
                 coalesce(u.full_name, 'Guest') AS customer, coalesce(u.email, o.guest_email) AS email, a.state, o.status, o.payment_status AS "paymentStatus", o.payment_method AS "paymentMethod",
                 (SELECT coalesce(sum(quantity), 0) FROM order_items WHERE order_id = o.id)::int AS items,
                 o.subtotal_minor AS subtotal, o.discount_minor AS discount, o.shipping_minor AS shipping, o.tax_minor AS tax, o.total_minor AS total,
                 (SELECT coalesce(sum(amount_minor), 0) FROM refunds WHERE order_id = o.id AND status = 'COMPLETED')::bigint AS refunded
            FROM orders o LEFT JOIN users u ON u.id = o.customer_id LEFT JOIN order_addresses a ON a.order_id = o.id AND a.address_type = 'SHIPPING'
           WHERE o.placed_at IS NOT NULL AND ${inPeriod('o.placed_at')}
           ORDER BY o.placed_at DESC, o.id`,
  },
  ledger: {
    title: 'Commission ledger',
    permission: 'commissions.view',
    columns: [['date', 'Recorded'], ['type', 'Type'], ['seller', 'Seller'], ['orderNumber', 'Order'], ['item', 'Item or reason'], ['gross', 'Gross', 'money'],
      ['discount', 'Seller discount', 'money'], ['platformDiscount', 'Platform discount', 'money'], ['commission', 'Commission', 'money'], ['adjustment', 'Adjustment', 'money'],
      ['net', 'Seller net', 'money'], ['platformEarning', 'Platform earning', 'money'], ['rule', 'Rule'], ['status', 'Status'], ['settlement', 'Settlement'], ['by', 'Recorded by']],
    sql: `SELECT to_char(e.created_at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD HH24:MI') AS date, e.entry_type AS type, s.display_name AS seller, o.order_number AS "orderNumber",
                 coalesce(i.title_snapshot, e.reason, e.note) AS item, e.gross_minor AS gross, e.discount_minor AS discount, e.platform_discount_minor AS "platformDiscount",
                 e.commission_minor AS commission, e.adjustment_minor AS adjustment, e.net_minor AS net, e.commission_minor - e.platform_discount_minor AS "platformEarning",
                 e.rule_snapshot->>'name' AS rule, e.status,
                 (SELECT st.settlement_number FROM settlement_items si JOIN seller_settlements st ON st.id = si.settlement_id WHERE si.commission_entry_id = e.id AND si.active LIMIT 1) AS settlement,
                 coalesce(u.full_name, CASE WHEN e.created_by IS NULL THEN 'System' END) AS by
            FROM commission_entries e JOIN sellers s ON s.id = e.seller_id LEFT JOIN orders o ON o.id = e.order_id LEFT JOIN order_items i ON i.id = e.order_item_id
            LEFT JOIN users u ON u.id = e.created_by
           WHERE ${inPeriod('e.created_at')}
           ORDER BY e.created_at, e.id`,
  },
  platform_earnings: {
    title: 'Platform earnings by seller',
    permission: 'commissions.view',
    columns: [['seller', 'Seller'], ['items', 'Items earned'], ['gross', 'Gross product value', 'money'], ['discount', 'Seller discounts', 'money'], ['platformDiscount', 'Platform-funded discounts', 'money'],
      ['commission', 'Commission (net of refunds)', 'money'], ['refunds', 'Refunds deducted', 'money'], ['adjustments', 'Adjustments', 'money'], ['sellerNet', 'Net seller payable', 'money'], ['platformEarning', 'Platform earnings', 'money']],
    sql: `SELECT s.display_name AS seller,
                 count(*) FILTER (WHERE e.entry_type = 'EARNING')::int AS items,
                 coalesce(sum(e.gross_minor) FILTER (WHERE e.entry_type IN ('EARNING','SHIPPING')), 0)::bigint AS gross,
                 coalesce(sum(e.discount_minor) FILTER (WHERE e.entry_type IN ('EARNING','SHIPPING')), 0)::bigint AS discount,
                 coalesce(sum(e.platform_discount_minor), 0)::bigint AS "platformDiscount",
                 coalesce(sum(e.commission_minor), 0)::bigint AS commission,
                 coalesce(-sum(e.gross_minor - e.discount_minor) FILTER (WHERE e.entry_type = 'REFUND'), 0)::bigint AS refunds,
                 coalesce(sum(e.adjustment_minor), 0)::bigint AS adjustments,
                 coalesce(sum(e.net_minor), 0)::bigint AS "sellerNet",
                 coalesce(sum(e.commission_minor - e.platform_discount_minor), 0)::bigint AS "platformEarning"
            FROM commission_entries e JOIN sellers s ON s.id = e.seller_id
           WHERE e.status <> 'VOID' AND ${inPeriod('e.earned_at')}
           GROUP BY s.id ORDER BY "platformEarning" DESC, s.display_name`,
  },
  settlements: {
    title: 'Seller settlements',
    permission: 'settlements.view',
    columns: [['number', 'Settlement'], ['seller', 'Seller'], ['periodStart', 'From'], ['periodEnd', 'To'], ['status', 'Status'], ['gross', 'Gross', 'money'], ['discount', 'Seller discounts', 'money'],
      ['commission', 'Commission', 'money'], ['refunds', 'Refunds', 'money'], ['adjustments', 'Adjustments', 'money'], ['net', 'Net payable', 'money'], ['generatedBy', 'Generated by'],
      ['approvedBy', 'Approved by'], ['paidAt', 'Paid'], ['utr', 'UTR']],
    sql: `SELECT st.settlement_number AS number, s.display_name AS seller, to_char(st.period_start, 'YYYY-MM-DD') AS "periodStart", to_char(st.period_end, 'YYYY-MM-DD') AS "periodEnd",
                 st.status, st.gross_minor AS gross, st.discount_minor AS discount, st.commission_minor AS commission, st.refund_minor AS refunds, st.adjustment_minor AS adjustments,
                 st.net_minor AS net, g.full_name AS "generatedBy", a.full_name AS "approvedBy", to_char(st.paid_at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD') AS "paidAt", st.payout_reference AS utr
            FROM seller_settlements st JOIN sellers s ON s.id = st.seller_id LEFT JOIN users g ON g.id = st.created_by LEFT JOIN users a ON a.id = st.approved_by
           WHERE ${inPeriod('st.created_at')}
           ORDER BY st.created_at, st.settlement_number`,
  },
  payouts: {
    title: 'Payouts',
    permission: 'settlements.view',
    columns: [['initiated', 'Started'], ['settlement', 'Settlement'], ['seller', 'Seller'], ['attempt', 'Attempt'], ['status', 'Status'], ['amount', 'Amount', 'money'], ['provider', 'Provider'],
      ['reference', 'Reference'], ['utr', 'UTR'], ['account', 'Account'], ['completed', 'Completed'], ['failure', 'Failure reason'], ['reconciled', 'Reconciled'], ['statement', 'Statement reference']],
    sql: `SELECT to_char(p.initiated_at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD HH24:MI') AS initiated, st.settlement_number AS settlement, s.display_name AS seller, p.attempt, p.status,
                 p.amount_minor AS amount, p.provider, p.provider_reference AS reference, p.utr,
                 CASE WHEN p.bank_snapshot IS NOT NULL THEN (p.bank_snapshot->>'bankName') || ' ****' || (p.bank_snapshot->>'accountLast4') END AS account,
                 to_char(p.completed_at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD HH24:MI') AS completed, p.failure_reason AS failure,
                 to_char(p.reconciled_at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD') AS reconciled, p.reconciliation_ref AS statement
            FROM payout_transactions p JOIN seller_settlements st ON st.id = p.settlement_id JOIN sellers s ON s.id = st.seller_id
           WHERE ${inPeriod('p.initiated_at')}
           ORDER BY p.initiated_at, p.id`,
  },
  seller_balances: {
    title: 'What each seller is owed (now)',
    permission: 'settlements.view',
    columns: [['seller', 'Seller'], ['inHold', 'In returns window', 'money'], ['ready', 'Ready to settle', 'money'], ['inSettlement', 'In a settlement', 'money'], ['settled', 'Paid out', 'money'], ['bank', 'Bank account']],
    sql: `SELECT s.display_name AS seller,
                 coalesce(sum(e.net_minor) FILTER (WHERE e.status = 'PENDING'), 0)::bigint AS "inHold",
                 coalesce(sum(e.net_minor) FILTER (WHERE e.status = 'ELIGIBLE' AND NOT EXISTS (SELECT 1 FROM settlement_items si WHERE si.commission_entry_id = e.id AND si.active)), 0)::bigint AS ready,
                 coalesce(sum(e.net_minor) FILTER (WHERE e.status = 'ELIGIBLE' AND EXISTS (SELECT 1 FROM settlement_items si WHERE si.commission_entry_id = e.id AND si.active)), 0)::bigint AS "inSettlement",
                 coalesce(sum(e.net_minor) FILTER (WHERE e.status = 'SETTLED'), 0)::bigint AS settled,
                 (SELECT b.verification_status FROM seller_bank_accounts b WHERE b.seller_id = s.id AND b.is_primary) AS bank
            FROM sellers s JOIN commission_entries e ON e.seller_id = s.id AND e.status <> 'VOID'
           WHERE CAST(:from AS date) <= CAST(:to AS date)
           GROUP BY s.id ORDER BY s.display_name`,
  },
  reconciliation: {
    title: 'Reconciliation exceptions',
    permission: 'payments.reconcile',
    columns: [['kind', 'Problem'], ['orderNumber', 'Order'], ['expected', 'Expected', 'money'], ['actual', 'Actual', 'money']],
    custom: async (p) => {
      const r = await reconciliation(p);
      return {
        rows: r.exceptions.map((e) => ({ kind: e.kind, orderNumber: e.orderNumber, expected: e.expectedMinor, actual: e.actualMinor })),
        summary: { orders: r.orders, orderValueMinor: r.orderValueMinor, capturedMinor: r.capturedMinor, refundedMinor: r.refundedMinor, netCollectedMinor: r.netCollectedMinor, codOutstandingMinor: r.codOutstandingMinor, commissionMinor: r.commissionMinor, paidOutMinor: r.paidOutMinor },
      };
    },
  },
};

export const reportList = (permissions) =>
  Object.entries(REPORTS).filter(([, r]) => permissions.includes(r.permission)).map(([key, r]) => ({ key, title: r.title, columns: r.columns.map(([k, l, t]) => ({ key: k, label: l, type: t ?? 'text' })) }));

export async function runReport(auth, key, { from, to }) {
  const report = REPORTS[key];
  if (!report) throw ApiError.notFound('Report not found.');
  if (!auth.permissions.includes(report.permission)) throw ApiError.forbidden();
  const days = (Date.parse(to) - Date.parse(from)) / 86_400_000;
  if (days > 366 * 2) throw ApiError.validation({ to: 'Choose a period of at most two years.' });
  let data;
  let summary = null;
  if (report.custom) ({ rows: data, summary } = await report.custom({ from, to }));
  else data = (await rows(`${report.sql} LIMIT ${EXPORT_LIMIT + 1}`, { from, to })).map(report.map ?? ((r) => r));
  const truncated = data.length > EXPORT_LIMIT;
  data = data.slice(0, EXPORT_LIMIT).map((r) => Object.fromEntries(report.columns.map(([k, , type]) => [k, type === 'money' ? Number(r[k] ?? 0) : r[k] ?? null])));
  // Totals of every numeric column except the first (the row label).
  const numeric = report.columns.filter(([k, , t], i) => i > 0 && (t === 'money' || (data.length > 0 && data.every((r) => typeof r[k] === 'number'))));
  const totals = Object.fromEntries(numeric.map(([k]) => [k, data.reduce((n, r) => n + Number(r[k] || 0), 0)]));
  return { key, title: report.title, period: { from, to, timezone: 'Asia/Kolkata' }, columns: report.columns.map(([k, l, t]) => ({ key: k, label: l, type: t ?? 'text' })), rows: data, totals, summary, truncated };
}

/** Text that a spreadsheet would run as a formula is prefixed with ' (CSV/formula injection). */
export const safeCell = (v) => (typeof v === 'string' && /^[=+\-@\t\r]/.test(v) ? `'${v}` : v);
const cellValue = (v, type) => (type === 'money' ? Number((Number(v) / 100).toFixed(2)) : safeCell(v));

export function toCsv(report) {
  const esc = (v) => {
    if (v === null || v === undefined) return '';
    const s = String(v);
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [report.columns.map((c) => esc(c.type === 'money' ? `${c.label} (INR)` : c.label)).join(',')];
  // Money always with two decimals in CSV (e.g. 500.00), so it reads as rupees and paise.
  for (const r of report.rows) lines.push(report.columns.map((c) => esc(c.type === 'money' ? (Number(r[c.key]) / 100).toFixed(2) : safeCell(r[c.key]))).join(','));
  return `\uFEFF${lines.join('\r\n')}\r\n`; // BOM so Excel opens UTF-8 (Hindi, ₹) correctly
}

export async function toXlsx(report) {
  const book = new ExcelJS.Workbook();
  book.creator = 'Sakhi Cart';
  book.created = new Date();
  const sheet = book.addWorksheet(report.title.slice(0, 31));
  sheet.columns = report.columns.map((c) => ({ header: c.type === 'money' ? `${c.label} (₹)` : c.label, key: c.key, width: Math.max(12, c.label.length + 4), style: c.type === 'money' ? { numFmt: '#,##0.00' } : {} }));
  sheet.getRow(1).font = { bold: true };
  sheet.views = [{ state: 'frozen', ySplit: 1 }];
  for (const r of report.rows) sheet.addRow(Object.fromEntries(report.columns.map((c) => [c.key, cellValue(r[c.key], c.type)])));
  const info = book.addWorksheet('About');
  info.addRows([['Report', report.title], ['From', report.period.from], ['To', report.period.to], ['Time zone', 'Asia/Kolkata'], ['Generated', new Date().toISOString()], ['Rows', report.rows.length], ...(report.truncated ? [['Note', `Cut at ${EXPORT_LIMIT} rows: choose a shorter period.`]] : [])]);
  return Buffer.from(await book.xlsx.writeBuffer());
}
