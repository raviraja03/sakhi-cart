import { models, sequelize } from '../../db/models/index.js';
import { ApiError } from '../../utils/ApiError.js';
import { recordAudit } from '../audit/audit.service.js';
import { one, rows } from '../backoffice/shared.js';
import { earningFor, pickRule, splitDiscount } from './calculations.js';
import { financePolicy } from './policy.js';

/**
 * Commission rules. A rule is GLOBAL (the default), for a CATEGORY (and its subcategories) or for one SELLER (a
 * negotiated rate, which applies only once approved). Every new rule and every change is a proposal that someone other
 * than its author approves (commissions.approve). Once decided, a rule's terms never change: a change is a new version
 * that replaces the old one from its start date, so the history of who was charged what, and why, is never lost.
 *
 *   PENDING_APPROVAL -> ACTIVE (approved) | REJECTED (reason)       ACTIVE -> RETIRED (ended now)
 *
 * Entries already in the ledger keep a snapshot of the rule that priced them, so ending or replacing a rule never
 * changes a commission that was already calculated.
 */

const SCOPE_ORDER = "CASE r.scope WHEN 'SELLER' THEN 0 WHEN 'CATEGORY' THEN 1 ELSE 2 END";
const STATUS_ORDER = "CASE r.status WHEN 'PENDING_APPROVAL' THEN 0 WHEN 'ACTIVE' THEN 1 WHEN 'RETIRED' THEN 2 ELSE 3 END";

export const toRule = (r) => ({
  id: r.id, name: r.name, scope: r.scope, categoryId: r.category_id, sellerId: r.seller_id, categoryName: r.category_name ?? null, sellerName: r.seller_name ?? null,
  rateBps: r.rate_bps, fixedFeeMinor: r.fixed_fee_minor, basis: r.basis, priority: r.priority, effectiveFrom: r.effective_from, effectiveTo: r.effective_to,
  status: r.status, replacesRuleId: r.replaces_rule_id, decisionNote: r.decision_note,
  createdBy: r.created_by_name ?? null, createdById: r.created_by, createdAt: r.created_at,
  approvedBy: r.approved_by_name ?? null, approvedAt: r.approved_at, retiredBy: r.retired_by_name ?? null, retiredAt: r.retired_at,
  entries: r.entries ?? 0,
  inEffect: r.status === 'ACTIVE' && new Date(r.effective_from) <= new Date() && (!r.effective_to || new Date(r.effective_to) > new Date()),
});

const RULE_SELECT = `SELECT r.*, c.name AS category_name, s.display_name AS seller_name, cu.full_name AS created_by_name, au.full_name AS approved_by_name,
    ru.full_name AS retired_by_name, (SELECT count(*)::int FROM commission_entries e WHERE e.commission_rule_id = r.id) AS entries
  FROM commission_rules r LEFT JOIN categories c ON c.id = r.category_id LEFT JOIN sellers s ON s.id = r.seller_id
  LEFT JOIN users cu ON cu.id = r.created_by LEFT JOIN users au ON au.id = r.approved_by LEFT JOIN users ru ON ru.id = r.retired_by`;

export async function listRules({ status } = {}) {
  const where = status ? 'WHERE r.status = :status' : '';
  return (await rows(`${RULE_SELECT} ${where} ORDER BY ${STATUS_ORDER}, ${SCOPE_ORDER}, r.priority DESC, r.effective_from DESC, r.created_at DESC`, { status })).map(toRule);
}

async function ruleRow(id, transaction) {
  const r = await one(`${RULE_SELECT} WHERE r.id = :id`, { id }, transaction);
  if (!r) throw ApiError.notFound('Commission rule not found.');
  return r;
}

/** A rule with the versions before and after it, and the audit trail of every decision. */
export async function ruleHistory(id) {
  const rule = await ruleRow(id);
  const chain = await rows(
    `WITH RECURSIVE back AS (SELECT r.id, r.replaces_rule_id FROM commission_rules r WHERE r.id = :id
                              UNION ALL SELECT p.id, p.replaces_rule_id FROM commission_rules p JOIN back b ON p.id = b.replaces_rule_id),
                    fwd AS (SELECT r.id FROM commission_rules r WHERE r.id = :id
                              UNION ALL SELECT n.id FROM commission_rules n JOIN fwd f ON n.replaces_rule_id = f.id)
     SELECT id FROM back UNION SELECT id FROM fwd`,
    { id },
  );
  const versions = (await rows(`${RULE_SELECT} WHERE r.id IN (:ids) ORDER BY r.effective_from, r.created_at`, { ids: chain.map((c) => c.id) })).map(toRule);
  const audit = await rows(
    `SELECT a.action, a.before_data, a.after_data, a.created_at, u.full_name AS actor, a.entity_id FROM audit_logs a LEFT JOIN users u ON u.id = a.actor_user_id
      WHERE a.entity_type = 'commission_rule' AND a.entity_id IN (:ids) ORDER BY a.created_at`,
    { ids: chain.map((c) => c.id) },
  );
  return { rule: toRule(rule), versions, audit: audit.map((a) => ({ ruleId: a.entity_id, action: a.action, before: a.before_data, after: a.after_data, at: a.created_at, by: a.actor })) };
}

const targetOf = (input) => ({
  categoryId: input.scope === 'CATEGORY' ? input.categoryId ?? null : null,
  sellerId: input.scope === 'SELLER' ? input.sellerId ?? null : null,
});

async function checkTarget(scope, { categoryId, sellerId }, transaction) {
  if (scope === 'CATEGORY') {
    if (!categoryId) throw ApiError.validation({ categoryId: 'Choose the category this rule applies to.' });
    if (!(await models.Category.count({ where: { id: categoryId }, transaction }))) throw ApiError.validation({ categoryId: 'That category does not exist.' });
  }
  if (scope === 'SELLER') {
    if (!sellerId) throw ApiError.validation({ sellerId: 'Choose the seller this rule applies to.' });
    const seller = await models.Seller.findByPk(sellerId, { transaction });
    if (!seller) throw ApiError.validation({ sellerId: 'That seller does not exist.' });
    if (seller.verificationStatus !== 'APPROVED') throw ApiError.validation({ sellerId: 'A seller-specific rate needs an approved seller.' });
  }
}

/** A new rule, waiting for approval. */
export async function proposeRule(req, input) {
  return sequelize.transaction(async (transaction) => {
    const target = targetOf(input);
    await checkTarget(input.scope, target, transaction);
    const rule = await models.CommissionRule.create({
      name: input.name, scope: input.scope, ...target, rateBps: input.rateBps, fixedFeeMinor: input.fixedFeeMinor ?? 0, basis: input.basis,
      priority: input.priority ?? 0, effectiveFrom: input.effectiveFrom, effectiveTo: input.effectiveTo ?? null, status: 'PENDING_APPROVAL', createdBy: req.auth.userId,
    }, { transaction });
    await recordAudit(req, { action: 'commission_rule.propose', entityType: 'commission_rule', entityId: rule.id, after: { ...input, ...target } }, { transaction });
    return toRule(await ruleRow(rule.id, transaction));
  });
}

const TERMS = ['name', 'rateBps', 'fixedFeeMinor', 'basis', 'priority', 'effectiveFrom', 'effectiveTo'];

/**
 * Changes a rule. A rule still waiting for approval is edited in place (and still needs approval). A decided rule is
 * never edited: the change becomes a new version, waiting for approval, that replaces it from its start date.
 */
export async function changeRule(req, id, changes) {
  return sequelize.transaction(async (transaction) => {
    const rule = await models.CommissionRule.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
    if (!rule) throw ApiError.notFound('Commission rule not found.');
    if (rule.status === 'PENDING_APPROVAL') {
      if (changes.scope && changes.scope !== rule.scope) {
        await checkTarget(changes.scope, targetOf({ ...rule.get(), ...changes }), transaction);
      } else if (changes.categoryId !== undefined || changes.sellerId !== undefined) {
        await checkTarget(rule.scope, targetOf({ ...rule.get(), ...changes }), transaction);
      }
      const before = rule.get({ plain: true });
      const scope = changes.scope ?? rule.scope;
      const target = changes.scope || changes.categoryId !== undefined || changes.sellerId !== undefined ? targetOf({ ...rule.get(), ...changes, scope }) : {};
      const values = Object.fromEntries(Object.entries({ ...changes, ...target }).filter(([, v]) => v !== undefined));
      if (values.effectiveTo !== undefined || values.effectiveFrom !== undefined) {
        const from = new Date(values.effectiveFrom ?? rule.effectiveFrom);
        const to = values.effectiveTo === undefined ? rule.effectiveTo : values.effectiveTo;
        if (to && new Date(to) <= from) throw ApiError.validation({ effectiveTo: 'The end must be after the start.' });
      }
      await rule.update(values, { transaction });
      await recordAudit(req, { action: 'commission_rule.edit', entityType: 'commission_rule', entityId: id, before: pick(before), after: values }, { transaction });
      return toRule(await ruleRow(id, transaction));
    }
    if (rule.status !== 'ACTIVE') throw ApiError.conflict('This rule has ended. Propose a new rule instead.');
    if (changes.scope || changes.categoryId !== undefined || changes.sellerId !== undefined) {
      throw ApiError.validation({ scope: 'A new version applies to the same sellers or category. To change who a rule covers, propose a new rule.' });
    }
    const open = await models.CommissionRule.count({ where: { replacesRuleId: id, status: 'PENDING_APPROVAL' }, transaction });
    if (open) throw ApiError.conflict('A change to this rule is already waiting for approval. Approve or reject it first.');
    const from = changes.effectiveFrom ? new Date(changes.effectiveFrom) : null;
    if (!from) throw ApiError.validation({ effectiveFrom: 'Choose the date the new terms start.' });
    if (from <= new Date(rule.effectiveFrom)) throw ApiError.validation({ effectiveFrom: 'The new version must start after the current one started.' });
    if (from < startOfTodayIndia()) throw ApiError.validation({ effectiveFrom: 'A change cannot start in the past. Choose today or a later date.' });
    if (rule.effectiveTo && from >= new Date(rule.effectiveTo)) throw ApiError.validation({ effectiveFrom: 'The current rule has already ended by then. Propose a new rule instead.' });
    const values = { ...Object.fromEntries(TERMS.map((k) => [k, rule[k]])), ...Object.fromEntries(Object.entries(changes).filter(([k, v]) => TERMS.includes(k) && v !== undefined)) };
    if (values.effectiveTo && new Date(values.effectiveTo) <= from) throw ApiError.validation({ effectiveTo: 'The end must be after the start.' });
    const version = await models.CommissionRule.create({
      ...values, scope: rule.scope, categoryId: rule.categoryId, sellerId: rule.sellerId, status: 'PENDING_APPROVAL', replacesRuleId: id, createdBy: req.auth.userId,
    }, { transaction });
    await recordAudit(req, { action: 'commission_rule.propose_version', entityType: 'commission_rule', entityId: version.id, before: pick(rule.get({ plain: true })), after: { ...values, replacesRuleId: id } }, { transaction });
    return toRule(await ruleRow(version.id, transaction));
  });
}

const pick = (r) => Object.fromEntries(['name', 'scope', 'categoryId', 'sellerId', ...TERMS, 'status'].map((k) => [k, r[k]]));
const startOfTodayIndia = () => {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
  return new Date(`${today}T00:00:00+05:30`);
};

/**
 * Approves (by someone other than the author) or rejects a proposed rule. Approving a version ends the rule it replaces
 * when the version starts. Two active rules for the same target and priority may not overlap in time: the choice of
 * rule must never be ambiguous.
 */
export async function decideRule(req, id, decision, { note } = {}) {
  const userId = req.auth.userId;
  return sequelize.transaction(async (transaction) => {
    // One decision at a time across all rules: overlap checks must see each other's results.
    await sequelize.query("SELECT pg_advisory_xact_lock(hashtext('commission_rules.decide'))", { transaction });
    const rule = await models.CommissionRule.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
    if (!rule) throw ApiError.notFound('Commission rule not found.');
    if (rule.status !== 'PENDING_APPROVAL') throw ApiError.conflict('This rule has already been decided.');
    if (rule.createdBy === userId) throw new ApiError(403, 'SEPARATION_OF_DUTIES', 'Someone else must approve or reject a rule you proposed.');
    if (decision === 'reject') {
      await rule.update({ status: 'REJECTED', decisionNote: note }, { transaction });
      await recordAudit(req, { action: 'commission_rule.reject', entityType: 'commission_rule', entityId: id, before: { status: 'PENDING_APPROVAL' }, after: { status: 'REJECTED', note } }, { transaction });
      return toRule(await ruleRow(id, transaction));
    }
    let replaced = null;
    if (rule.replacesRuleId) {
      replaced = await models.CommissionRule.findByPk(rule.replacesRuleId, { transaction, lock: transaction.LOCK.UPDATE });
      if (replaced.status !== 'ACTIVE') throw ApiError.conflict('The rule this version replaces has ended. Propose a new rule instead.');
      if (replaced.effectiveTo && rule.effectiveFrom >= replaced.effectiveTo) throw ApiError.conflict('The rule this version replaces ends before the version starts. Propose a new rule instead.');
      const priced = await one(
        'SELECT count(*)::int AS n FROM commission_entries WHERE commission_rule_id = :rid AND earned_at >= :from',
        { rid: replaced.id, from: rule.effectiveFrom },
        transaction,
      );
      if (priced.n > 0) throw ApiError.conflict('Commissions after the new start date were already calculated with the current rule. Choose a later start date.');
    }
    const overlap = await one(
      `SELECT r.id, r.name FROM commission_rules r
        WHERE r.status IN ('ACTIVE','RETIRED') AND r.scope = :scope AND r.priority = :priority AND r.id <> :id AND (CAST(:replaced AS uuid) IS NULL OR r.id <> CAST(:replaced AS uuid))
          AND r.category_id IS NOT DISTINCT FROM CAST(:categoryId AS uuid) AND r.seller_id IS NOT DISTINCT FROM CAST(:sellerId AS uuid)
          AND r.effective_from < coalesce(CAST(:to AS timestamptz), 'infinity')
          AND least(coalesce(r.effective_to, 'infinity'), coalesce(r.retired_at, 'infinity')) > CAST(:from AS timestamptz)
        LIMIT 1`,
      {
        scope: rule.scope, priority: rule.priority, id, replaced: replaced?.id ?? null, categoryId: rule.categoryId, sellerId: rule.sellerId,
        from: rule.effectiveFrom, to: rule.effectiveTo,
      },
      transaction,
    );
    if (overlap) throw new ApiError(409, 'RULE_OVERLAP', `"${overlap.name}" already applies to the same ${rule.scope === 'GLOBAL' ? 'marketplace' : rule.scope.toLowerCase()} with the same priority during these dates. End it first, give this rule another priority, or change its dates.`);
    const now = new Date();
    await rule.update({ status: 'ACTIVE', approvedBy: userId, approvedAt: now, decisionNote: note ?? null }, { transaction });
    if (replaced && (!replaced.effectiveTo || replaced.effectiveTo > rule.effectiveFrom)) {
      await replaced.update({ effectiveTo: rule.effectiveFrom, ...(rule.effectiveFrom <= now && { status: 'RETIRED', retiredBy: userId, retiredAt: now }) }, { transaction });
    }
    await recordAudit(req, { action: 'commission_rule.approve', entityType: 'commission_rule', entityId: id, before: { status: 'PENDING_APPROVAL' }, after: { status: 'ACTIVE', note, replaces: replaced?.id ?? null } }, { transaction });
    return toRule(await ruleRow(id, transaction));
  });
}

/**
 * Ends an active rule: on a later date (it stays active until then), or now (retired at once). A rule retired before it
 * started never applies. A retired rule still prices items delivered while it was in force, if those are calculated later.
 */
export async function endRule(req, id, { effectiveTo, note }) {
  return sequelize.transaction(async (transaction) => {
    const rule = await models.CommissionRule.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
    if (!rule) throw ApiError.notFound('Commission rule not found.');
    if (rule.status !== 'ACTIVE') throw ApiError.conflict('Only an active rule can be ended.');
    const now = new Date();
    const end = effectiveTo ? new Date(effectiveTo) : now;
    if (end < new Date(now.getTime() - 60_000)) throw ApiError.validation({ effectiveTo: 'A rule cannot be ended in the past.' });
    if (rule.effectiveTo && end > rule.effectiveTo) throw ApiError.validation({ effectiveTo: 'The rule already ends earlier. An approved rule can only be ended sooner.' });
    const before = { effectiveTo: rule.effectiveTo, status: rule.status };
    const retireNow = end <= now || end <= rule.effectiveFrom;
    const values = { decisionNote: note ?? rule.decisionNote };
    if (retireNow) Object.assign(values, { status: 'RETIRED', retiredBy: req.auth.userId, retiredAt: now });
    const newEnd = retireNow ? now : end;
    if (newEnd > rule.effectiveFrom && (!rule.effectiveTo || newEnd < rule.effectiveTo)) values.effectiveTo = newEnd;
    await rule.update(values, { transaction });
    await recordAudit(req, { action: 'commission_rule.end', entityType: 'commission_rule', entityId: id, before, after: { effectiveTo: rule.effectiveTo, status: rule.status, note } }, { transaction });
    return toRule(await ruleRow(id, transaction));
  });
}

/**
 * Which rule would price an item and what the seller and platform would get: for checking rules before approving them.
 * Uses the live finance settings (who funds platform coupons).
 */
export async function previewCommission({ sellerId, categoryId, unitPriceMinor, quantity, discountMinor = 0, sellerCoupon = false, taxIncludedMinor = 0, at, includePending = false }) {
  const [seller, category, policy] = await Promise.all([
    sellerId ? models.Seller.findByPk(sellerId, { attributes: ['id', 'displayName'] }) : null,
    categoryId ? models.Category.findByPk(categoryId, { attributes: ['id', 'name', 'parentId'] }) : null,
    financePolicy(),
  ]);
  if (sellerId && !seller) throw ApiError.validation({ sellerId: 'That seller does not exist.' });
  if (categoryId && !category) throw ApiError.validation({ categoryId: 'That category does not exist.' });
  const list = await rows(`SELECT * FROM commission_rules WHERE status IN (${includePending ? "'ACTIVE','RETIRED','PENDING_APPROVAL'" : "'ACTIVE','RETIRED'"})`);
  const rules = list.map((r) => ({ ...toRule(r), status: r.status === 'PENDING_APPROVAL' ? 'ACTIVE' : r.status, pending: r.status === 'PENDING_APPROVAL' }));
  const when = at ? new Date(at) : new Date();
  const rule = pickRule(rules, { sellerId, categoryId, parentCategoryId: category?.parentId ?? null, at: when });
  if (discountMinor > unitPriceMinor * quantity) throw ApiError.validation({ discountMinor: 'The discount cannot be more than the price.' });
  const item = { unitPriceMinor, quantity, discountMinor, taxIncludedMinor };
  const funding = { couponSellerId: sellerCoupon ? sellerId ?? 'seller' : null, platformCouponFundedBy: policy.platformCouponFundedBy };
  return {
    at: when.toISOString(),
    rule: rule ? { id: rule.id, name: rule.name, scope: rule.scope, rateBps: rule.rateBps, fixedFeeMinor: rule.fixedFeeMinor, basis: rule.basis, pending: rule.pending } : null,
    discountFunding: splitDiscount(discountMinor, funding),
    breakdown: rule ? earningFor(item, rule, funding) : null,
    customerPaysMinor: unitPriceMinor * quantity - discountMinor,
  };
}
