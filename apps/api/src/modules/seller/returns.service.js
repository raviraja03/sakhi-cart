import { models } from '../../db/models/index.js';
import { mediaUrl } from '../../integrations/mediaStore.js';
import { ApiError } from '../../utils/ApiError.js';
import { returnAction } from '../backoffice/returns.service.js';
import { like, one, page, rows } from '../backoffice/shared.js';

/**
 * Return requests for a seller's own items. The seller can approve or reject a request (a rejection needs a reason the
 * customer will read) and confirm that the item came back (and whether it can be sold again). The refund itself is run
 * by the platform's finance team; the seller sees its status. No customer contact details are shown here.
 */

const image = (key) => (key ? mediaUrl(key.replace(/\.webp$/, '-sm.webp')) : null);
const FROM = `FROM return_requests rr JOIN orders o ON o.id = rr.order_id JOIN order_items i ON i.id = rr.order_item_id
              LEFT JOIN seller_orders so ON so.id = i.seller_order_id LEFT JOIN refunds rf ON rf.id = rr.refund_id`;
const SELECT = `rr.id, rr.return_number, rr.status, rr.reason_code, rr.reason_text, rr.quantity, rr.decision_note, rr.decided_at, rr.received_at,
                rr.closed_at, rr.created_at, o.order_number, so.id AS seller_order_id, i.id AS order_item_id, i.title_snapshot, i.variant_title_snapshot,
                i.sku_snapshot, i.image_key_snapshot, i.unit_price_minor, i.line_total_minor, i.quantity AS item_quantity,
                rf.status AS refund_status, rf.amount_minor AS refund_amount, rf.completed_at AS refund_completed_at`;

const toReturn = (x) => ({
  id: x.id, returnNumber: x.return_number, status: x.status, reasonCode: x.reason_code, reasonText: x.reason_text, quantity: x.quantity,
  decisionNote: x.decision_note, decidedAt: x.decided_at, receivedAt: x.received_at, closedAt: x.closed_at, createdAt: x.created_at,
  orderNumber: x.order_number, sellerOrderId: x.seller_order_id,
  item: { id: x.order_item_id, title: x.title_snapshot, variant: x.variant_title_snapshot, sku: x.sku_snapshot, imageUrl: image(x.image_key_snapshot), unitPriceMinor: x.unit_price_minor },
  valueMinor: Math.round((x.line_total_minor / x.item_quantity) * x.quantity),
  refund: x.refund_status ? { status: x.refund_status, amountMinor: x.refund_amount, completedAt: x.refund_completed_at } : null,
  actions: {
    approve: x.status === 'REQUESTED',
    reject: ['REQUESTED', 'APPROVED'].includes(x.status),
    receive: x.status === 'APPROVED',
  },
});

export async function listReturns(sellerId, { status, q, page: p, pageSize }) {
  const where = ['rr.seller_id = :sellerId'];
  const r = { sellerId };
  if (status === 'OPEN') where.push(`rr.status IN ('REQUESTED','APPROVED','RECEIVED')`);
  else if (status) { where.push('rr.status = :status'); r.status = status; }
  if (q) { where.push('(rr.return_number ILIKE :like OR o.order_number ILIKE :like)'); r.like = like(q); }
  const [result, counts] = await Promise.all([
    page(SELECT, FROM, where, r, { page: p, pageSize, orderBy: 'rr.created_at DESC, rr.id', map: toReturn }),
    rows('SELECT status, count(*)::int AS n FROM return_requests WHERE seller_id = :sellerId GROUP BY status', { sellerId }),
  ]);
  return { ...result, statusCounts: Object.fromEntries(counts.map((x) => [x.status, x.n])) };
}

export async function getReturn(sellerId, id) {
  const x = await one(`SELECT ${SELECT} ${FROM} WHERE rr.id = :id AND rr.seller_id = :sellerId`, { id, sellerId });
  if (!x) throw ApiError.notFound('Return not found.');
  return toReturn(x);
}

const ACTIONS = { approve: 'approve', reject: 'reject', receive: 'receive' };

/** approve | reject (note required) | receive (restock: the item can be sold again). */
export async function sellerReturnAction(req, sellerId, id, action, { note, restock = false } = {}) {
  // seller_id on a return never changes, so checking ownership first cannot be raced.
  const owned = await models.ReturnRequest.findOne({ where: { id, sellerId }, attributes: ['id'] });
  if (!owned) throw ApiError.notFound('Return not found.');
  await returnAction(req, id, ACTIONS[action], { note, restock: action === 'receive' && restock });
  return getReturn(sellerId, id);
}
