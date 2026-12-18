import { toPaise } from '../../lib/format.js';

/** Labels and helpers shared by the finance screens. */
export const ENTRY_TYPE = { EARNING: 'Sale', SHIPPING: 'Delivery charge', REFUND: 'Refund', ADJUSTMENT: 'Adjustment', REVERSAL: 'Adjustment reversed' };
export const ADJUSTMENT_KIND = { CORRECTION: 'Correction', REFUND_RECOVERY: 'Refund recovery', SHIPPING: 'Shipping', PENALTY: 'Penalty', GOODWILL: 'Goodwill', OTHER: 'Other' };
export const BASIS = { ITEM_PRICE_AFTER_DISCOUNT: 'Price the customer paid', ITEM_PRICE: 'List price (before discounts)', ITEM_PRICE_EXCL_GST: 'Price paid, without GST' };
/** "reference, UTR, amount in rupees, paid on (optional)", one line each; a header line is skipped. */
export function parseStatement(text) {
  const lines = [];
  const problems = [];
  text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).forEach((l, i) => {
    const [reference, utr, amount, paidOn] = l.split(/[,\t;]/).map((x) => x.trim());
    if (i === 0 && !toPaise(amount)) return;
    const amountMinor = toPaise(amount);
    if (!reference || !utr || !amountMinor) { problems.push(`Line ${i + 1}: needs a reference, a UTR and an amount.`); return; }
    lines.push({ reference, utr: utr.toUpperCase(), amountMinor, ...(/^\d{4}-\d{2}-\d{2}$/.test(paidOn ?? '') ? { paidOn } : {}) });
  });
  return { lines, problems };
}

