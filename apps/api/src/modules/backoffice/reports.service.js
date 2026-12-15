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
