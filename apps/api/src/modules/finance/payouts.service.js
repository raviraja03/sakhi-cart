import { UniqueConstraintError } from 'sequelize';
import { models, sequelize } from '../../db/models/index.js';
import { payoutProvider } from '../../integrations/payouts.js';
import { ApiError } from '../../utils/ApiError.js';
import { recordAudit } from '../audit/audit.service.js';
import { one, page, rows } from '../backoffice/shared.js';
import { toPayout } from './settlements.service.js';
import { notify } from '../notifications/notify.service.js';

/**
 * Payouts: paying an APPROVED settlement into the seller's verified bank account, through the payout provider
 * (integrations/payouts.js: a controlled manual workflow until a provider is approved).
 *
 *   initiate   APPROVED (or FAILED, to send again) -> payout PROCESSING, settlement PROCESSING
 *   complete   payout COMPLETED with the bank reference (UTR) -> settlement PAID, its ledger entries SETTLED
 *   fail       payout FAILED with the reason -> settlement FAILED (send again, or cancel the settlement)
 *
 * Duplicate payouts are impossible: the settlement row is locked, the database allows one live payout per settlement and
 * each UTR once, and a repeated request with the same idempotency key returns the first payout.
 */

const PAYOUT_SELECT = `SELECT p.*, s.settlement_number, sel.display_name AS seller_name, u.full_name AS initiated_by_name, cu.full_name AS completed_by_name, ru.full_name AS reconciled_by_name
  FROM payout_transactions p JOIN seller_settlements s ON s.id = p.settlement_id JOIN sellers sel ON sel.id = s.seller_id
  LEFT JOIN users u ON u.id = p.initiated_by LEFT JOIN users cu ON cu.id = p.completed_by LEFT JOIN users ru ON ru.id = p.reconciled_by`;

const payoutById = async (id, transaction) => toPayout(await one(`${PAYOUT_SELECT} WHERE p.id = :id`, { id }, transaction));

export function listPayouts({ sellerId, status, reconciled, q, page: p, pageSize }) {
  const where = [];
  const r = {};
  if (sellerId) { where.push('s.seller_id = :sellerId'); r.sellerId = sellerId; }
  if (status) { where.push('p.status = :status'); r.status = status; }
  if (reconciled === 'no') where.push("p.status = 'COMPLETED' AND p.reconciled_at IS NULL");
  if (reconciled === 'yes') where.push('p.reconciled_at IS NOT NULL');
  if (q) { where.push('(s.settlement_number ILIKE :q OR p.utr ILIKE :q OR p.provider_reference ILIKE :q OR sel.display_name ILIKE :q)'); r.q = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`; }
  return page(
    'p.*, s.settlement_number, sel.display_name AS seller_name, u.full_name AS initiated_by_name, cu.full_name AS completed_by_name, ru.full_name AS reconciled_by_name',
    `FROM payout_transactions p JOIN seller_settlements s ON s.id = p.settlement_id JOIN sellers sel ON sel.id = s.seller_id
     LEFT JOIN users u ON u.id = p.initiated_by LEFT JOIN users cu ON cu.id = p.completed_by LEFT JOIN users ru ON ru.id = p.reconciled_by`,
    where, r, { page: p, pageSize, orderBy: 'p.initiated_at DESC, p.id', map: (x) => toPayout(x) },
  );
}

async function initiateIn(req, settlementId, { idempotencyKey = null } = {}, transaction) {
  const s = await models.SellerSettlement.findByPk(settlementId, { transaction, lock: transaction.LOCK.UPDATE });
  if (!s) throw ApiError.notFound('Settlement not found.');
  if (idempotencyKey) {
    const earlier = await models.PayoutTransaction.findOne({ where: { idempotencyKey }, transaction });
    if (earlier) {
      if (earlier.settlementId !== settlementId) throw new ApiError(409, 'IDEMPOTENCY_KEY_REUSED', 'This request key was already used for another payout.');
      return { payout: earlier, replay: true };
    }
  }
  if (['PROCESSING', 'PAID'].includes(s.status)) throw new ApiError(409, 'PAYOUT_EXISTS', s.status === 'PAID' ? 'This settlement has already been paid.' : 'A payout for this settlement is already in progress.');
  if (!['APPROVED', 'FAILED'].includes(s.status)) throw ApiError.conflict('Approve the settlement before paying it.');
  const bank = await models.SellerBankAccount.findOne({ where: { sellerId: s.sellerId, isPrimary: true }, transaction });
  if (!bank) throw new ApiError(409, 'NO_BANK_ACCOUNT', 'The seller has no bank account on file.');
  if (bank.verificationStatus !== 'VERIFIED') throw new ApiError(409, 'BANK_NOT_VERIFIED', 'The seller\'s bank account is not verified. Verify the bank proof first.');
  const provider = payoutProvider();
  const attempt = (await models.PayoutTransaction.count({ where: { settlementId }, transaction })) + 1;
  const sent = await provider.send({ settlementNumber: s.settlementNumber, attempt, amountMinor: Number(s.netMinor), bank });
  const now = new Date();
  let payout;
  try {
    payout = await models.PayoutTransaction.create({
      settlementId, sellerBankAccountId: bank.id, amountMinor: s.netMinor, status: sent.status, provider: provider.name, providerReference: sent.reference,
      attempt, idempotencyKey, initiatedBy: req.auth.userId, initiatedAt: now,
      bankSnapshot: { bankName: bank.bankName, accountHolderName: bank.accountHolderName, accountLast4: bank.accountLast4, ifsc: bank.ifsc },
    }, { transaction });
  } catch (error) {
    if (error instanceof UniqueConstraintError) throw new ApiError(409, 'PAYOUT_EXISTS', 'A payout for this settlement already exists.');
    throw error;
  }
  await s.update({ status: 'PROCESSING' }, { transaction });
  await recordAudit(req, { action: 'payout.initiate', entityType: 'payout_transaction', entityId: payout.id, after: { settlementId, amountMinor: Number(s.netMinor), provider: provider.name, reference: sent.reference, attempt } }, { transaction });
  return { payout, replay: false };
}

async function completeIn(req, payout, { utr, reconciliationRef = null }, transaction) {
  if (!['INITIATED', 'PROCESSING'].includes(payout.status)) throw ApiError.conflict(payout.status === 'COMPLETED' ? 'This payout is already completed.' : 'A failed payout cannot be completed. Send it again.');
  const s = await models.SellerSettlement.findByPk(payout.settlementId, { transaction, lock: transaction.LOCK.UPDATE });
  if (s.status !== 'PROCESSING') throw ApiError.conflict('The settlement is not waiting for this payout.');
  const used = await models.PayoutTransaction.findOne({ where: { utr }, transaction });
  if (used) throw new ApiError(409, 'DUPLICATE_UTR', 'This bank reference (UTR) is already recorded for another payout.');
  const now = new Date();
  try {
    await payout.update({
      status: 'COMPLETED', utr, completedAt: now, completedBy: req.auth.userId,
      ...(reconciliationRef && { reconciledAt: now, reconciledBy: req.auth.userId, reconciliationRef }),
    }, { transaction });
  } catch (error) {
    if (error instanceof UniqueConstraintError) throw new ApiError(409, 'DUPLICATE_UTR', 'This bank reference (UTR) is already recorded for another payout.');
    throw error;
  }
  await s.update({ status: 'PAID', paidAt: now, payoutReference: utr }, { transaction });
  await sequelize.query(
    "UPDATE commission_entries SET status = 'SETTLED' WHERE id IN (SELECT commission_entry_id FROM settlement_items WHERE settlement_id = :id AND active) AND status = 'ELIGIBLE'",
    { replacements: { id: s.id }, transaction },
  );
  await recordAudit(req, { action: 'payout.complete', entityType: 'payout_transaction', entityId: payout.id, after: { settlementId: s.id, utr, amountMinor: Number(payout.amountMinor), reconciliationRef } }, { transaction });
  await notify('settlement.updated', { settlementId: s.id, status: 'PAID', reference: `Bank reference (UTR): ${utr}.` }, transaction);
}

/** Starts the payout of an approved (or failed) settlement. */
export async function initiatePayout(req, settlementId, options = {}) {
  const { payout, replay } = await sequelize.transaction((transaction) => initiateIn(req, settlementId, options, transaction));
  return { ...(await payoutById(payout.id)), replay };
}

/** Records the bank transfer reference: the payout is complete and the settlement paid. */
export async function completePayout(req, payoutId, { utr }) {
  return sequelize.transaction(async (transaction) => {
    const payout = await models.PayoutTransaction.findByPk(payoutId, { transaction, lock: transaction.LOCK.UPDATE });
    if (!payout) throw ApiError.notFound('Payout not found.');
    await completeIn(req, payout, { utr }, transaction);
    return payoutById(payoutId, transaction);
  });
}

/** The transfer did not go through (rejected by the bank, wrong account): the settlement can be sent again or cancelled. */
export async function failPayout(req, payoutId, { reason }) {
  return sequelize.transaction(async (transaction) => {
    const payout = await models.PayoutTransaction.findByPk(payoutId, { transaction, lock: transaction.LOCK.UPDATE });
    if (!payout) throw ApiError.notFound('Payout not found.');
    if (!['INITIATED', 'PROCESSING'].includes(payout.status)) throw ApiError.conflict('Only a payout in progress can be marked failed.');
    const s = await models.SellerSettlement.findByPk(payout.settlementId, { transaction, lock: transaction.LOCK.UPDATE });
    await payout.update({ status: 'FAILED', failureReason: reason, failedAt: new Date() }, { transaction });
    await s.update({ status: 'FAILED' }, { transaction });
    await recordAudit(req, { action: 'payout.fail', entityType: 'payout_transaction', entityId: payoutId, after: { settlementId: s.id, reason } }, { transaction });
    await notify('settlement.updated', { settlementId: s.id, status: 'FAILED', key: payoutId }, transaction);
    return payoutById(payoutId, transaction);
  });
}

/** One step for a transfer already made by hand: initiate and complete with its UTR, atomically. */
export async function recordManualPayout(req, settlementId, { utr, idempotencyKey = null }) {
  return sequelize.transaction(async (transaction) => {
    const { payout, replay } = await initiateIn(req, settlementId, { idempotencyKey }, transaction);
    if (!replay) await completeIn(req, payout, { utr }, transaction);
    return { ...(await payoutById(payout.id, transaction)), replay };
  });
}

/**
 * Matches bank statement lines to payouts. Each line names the payout (its reference, or the settlement number), the
 * UTR, the amount and the date. A matching payout in progress is completed and marked reconciled; a completed payout with
 * the same UTR is marked reconciled. Anything else is reported and changes nothing. The whole batch is one transaction.
 */
export async function reconcilePayouts(req, { statementRef, lines }) {
  return sequelize.transaction(async (transaction) => {
    const results = [];
    for (const line of lines) {
      const ref = line.reference.trim();
      const payout = await models.PayoutTransaction.findOne({
        where: sequelize.literal(`(provider_reference = ${sequelize.escape(ref)} OR settlement_id IN (SELECT id FROM seller_settlements WHERE settlement_number = ${sequelize.escape(ref)}))`),
        order: [['attempt', 'DESC']], transaction, lock: transaction.LOCK.UPDATE,
      });
      const out = (outcome, extra = {}) => results.push({ reference: ref, utr: line.utr, amountMinor: line.amountMinor, outcome, ...extra });
      if (!payout) { out('NOT_FOUND'); continue; }
      const base = { payoutId: payout.id, expectedMinor: Number(payout.amountMinor) };
      if (payout.status === 'FAILED' || payout.status === 'REVERSED') { out('PAYOUT_NOT_LIVE', { ...base, status: payout.status }); continue; }
      if (Number(payout.amountMinor) !== line.amountMinor) { out('AMOUNT_MISMATCH', base); continue; }
      const reference = `${statementRef}${line.paidOn ? ` (${line.paidOn})` : ''}`;
      if (payout.status === 'COMPLETED') {
        if (payout.utr !== line.utr) { out('UTR_MISMATCH', { ...base, recordedUtr: payout.utr }); continue; }
        if (payout.reconciledAt) { out('ALREADY_RECONCILED', base); continue; }
        await payout.update({ reconciledAt: new Date(), reconciledBy: req.auth.userId, reconciliationRef: reference }, { transaction });
        await recordAudit(req, { action: 'payout.reconcile', entityType: 'payout_transaction', entityId: payout.id, after: { utr: line.utr, statementRef: reference } }, { transaction });
        out('RECONCILED', base);
        continue;
      }
      const used = await models.PayoutTransaction.count({ where: { utr: line.utr }, transaction });
      if (used) { out('DUPLICATE_UTR', base); continue; }
      await completeIn(req, payout, { utr: line.utr, reconciliationRef: reference }, transaction);
      out('COMPLETED_AND_RECONCILED', base);
    }
    const summary = results.reduce((m, r) => ({ ...m, [r.outcome]: (m[r.outcome] ?? 0) + 1 }), {});
    await recordAudit(req, { action: 'payout.reconcile_batch', entityType: 'payout_transaction', after: { statementRef, lines: lines.length, summary } }, { transaction });
    return { statementRef, results, summary };
  });
}

/** Payout problems for finance to look at. */
export async function payoutExceptions() {
  const list = await rows(
    `SELECT 'PAID_WITHOUT_PAYOUT' AS kind, s.id AS settlement_id, s.settlement_number, sel.display_name AS seller, s.net_minor AS expected, 0::bigint AS actual, NULL::uuid AS payout_id, s.paid_at AS at
       FROM seller_settlements s JOIN sellers sel ON sel.id = s.seller_id
      WHERE s.status = 'PAID' AND NOT EXISTS (SELECT 1 FROM payout_transactions p WHERE p.settlement_id = s.id AND p.status = 'COMPLETED')
     UNION ALL
     SELECT 'PAYOUT_AMOUNT_MISMATCH', s.id, s.settlement_number, sel.display_name, s.net_minor, p.amount_minor, p.id, p.completed_at
       FROM payout_transactions p JOIN seller_settlements s ON s.id = p.settlement_id JOIN sellers sel ON sel.id = s.seller_id
      WHERE p.status IN ('PROCESSING','COMPLETED') AND p.amount_minor <> s.net_minor
     UNION ALL
     SELECT 'PAYOUT_STUCK', s.id, s.settlement_number, sel.display_name, p.amount_minor, 0, p.id, p.initiated_at
       FROM payout_transactions p JOIN seller_settlements s ON s.id = p.settlement_id JOIN sellers sel ON sel.id = s.seller_id
      WHERE p.status IN ('INITIATED','PROCESSING') AND p.initiated_at < now() - interval '3 days'
     UNION ALL
     SELECT 'NOT_RECONCILED', s.id, s.settlement_number, sel.display_name, p.amount_minor, p.amount_minor, p.id, p.completed_at
       FROM payout_transactions p JOIN seller_settlements s ON s.id = p.settlement_id JOIN sellers sel ON sel.id = s.seller_id
      WHERE p.status = 'COMPLETED' AND p.reconciled_at IS NULL AND p.completed_at < now() - interval '7 days'
     UNION ALL
     SELECT 'PAYOUT_FAILED', s.id, s.settlement_number, sel.display_name, s.net_minor, 0, NULL, s.updated_at
       FROM seller_settlements s JOIN sellers sel ON sel.id = s.seller_id WHERE s.status = 'FAILED'
     ORDER BY 1, 8`,
  );
  return list.map((e) => ({ kind: e.kind, settlementId: e.settlement_id, settlementNumber: e.settlement_number, seller: e.seller, expectedMinor: Number(e.expected), actualMinor: Number(e.actual), payoutId: e.payout_id, at: e.at }));
}
