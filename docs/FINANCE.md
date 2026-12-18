# Marketplace finance

Commission rules, the seller ledger, settlements, payouts and reconciliation (Milestone 2, Phase 8, requested as "Milestone 2, Phase 8").
Amounts are integer paise. Dates are India time (Asia/Kolkata). Code: `apps/api/src/modules/finance`, `apps/admin/src/modules/finance`,
the seller earnings page in the storefront. Migration `0016_marketplace_finance.sql`.

## Business decisions still open

None of these are settled. Each one is a setting or a rule that finance can change without a release. The values below are working proposals.

| Decision | Where | Proposal shipped |
|---|---|---|
| Commission percentage (global, per category, per seller) | Admin › Finance › Commission rules (approved by a second person) | No rule exists: nothing is charged until one is approved |
| Calculation basis | Each rule: price the customer paid, list price, or price paid without GST | Price the customer paid |
| Settlement cycle | Setting `finance.settlement_cycle`: WEEKLY, FORTNIGHTLY, MONTHLY | WEEKLY (Monday to Sunday) |
| Payout eligibility (returns window) | Setting `finance.settlement_hold_days` | 7 days after delivery |
| Minimum payout | Setting `finance.minimum_payout_minor` | 0 (no minimum); smaller balances are carried forward |
| Who pays for platform coupons | Setting `finance.platform_coupon_funded_by` | The platform (the seller is paid on the full price). A seller's own coupon is always paid by that seller |
| Commission on refunded items | Setting `finance.refund_commission`: REVERSE (given back) or RETAIN | REVERSE |
| Delivery charges | Setting `finance.shipping_to_seller` | Passed to the seller, no commission |
| Payout provider | `src/integrations/payouts.js` | None approved: a controlled manual workflow (bank transfer, confirmed with the UTR) |

The terms in force when a settlement is generated are copied onto it (`terms`), and each ledger line keeps a copy of the rule that priced it,
so changing a setting or a rule never changes past figures.

## Commission rules

- **Scopes.** A seller rule beats a category rule (the item's category, then its parent), which beats the global default. Within a scope, higher priority wins, then the latest start.
- **Approval.** Every new rule and every change is a proposal (`PENDING_APPROVAL`). Someone with `commissions.approve` other than its author approves or rejects it (with a reason).
- **Immutability.** A decided rule is never edited. "Change" creates a new version (`replaces_rule_id`) that starts no earlier than today and ends the old one when it is approved.
  "End" retires a rule now or shortens it. A database trigger refuses any other change.
- **History.** Versions and every decision (who, when, note) are shown in the admin panel and kept in the audit log.
- **No overlaps.** Two approved rules for the same scope, target and priority cannot overlap in time (`RULE_OVERLAP`).
- **Preview.** Admin can try a price, quantity and discount against the current rules (optionally including proposals) to see the split before approving.

## The ledger

Every money movement for a seller is an append-only line in `commission_entries`. The ledger posts automatically every hour (`startLedgerJob`, one instance at a time via an advisory lock), or on demand.

| Line | When | Amounts |
|---|---|---|
| EARNING | Item delivered | gross, seller-funded discount, platform-funded discount, commission base, commission, net |
| SHIPPING | Seller order delivered with a delivery charge (if passed to sellers) | net = the charge, no commission |
| REFUND | Refund completed on an earned item | every component reversed in proportion; partial refunds computed on the running total, so they add up exactly |
| ADJUSTMENT | Finance records a credit or debit | amount, kind, reason, person; optionally tied to an order or refund |
| REVERSAL | Finance reverses an adjustment | the opposite amount; the original stays |

Identities (enforced by database checks and tests):

- net to seller = gross − seller-funded discount − commission + adjustment
- platform earning = commission − platform-funded discount
- what the customer paid = gross − all discounts

Statuses: `PENDING` (returns window) → `ELIGIBLE` (ready to settle) → `SETTLED` (paid). These are the only changes the database allows; amounts can never change and lines can never be deleted.
`VOID` exists only on lines written before this phase.

**Refunds not charged to a seller.** A refund of a whole order (not of an item), or beyond an item's price, is not split between sellers automatically. Such refunds are listed
(Ledger tab, Reconciliation, the overview count) until finance charges them to a seller with a `REFUND_RECOVERY` adjustment.

## Settlements

```
PENDING_APPROVAL ─approve (not the generator)→ APPROVED ─start payout→ PROCESSING ─confirm with UTR→ PAID
        └─reject (reason)→ REJECTED                  │                      └─mark failed→ FAILED ─send again→ PROCESSING
                                                     └──────── cancel (reason) ←──────────────┘ → CANCELLED
```

- **Generate.** For the period due (or given dates): one settlement per seller with every `ELIGIBLE` line, not in a live settlement, whose hold ended by the end of the period.
  Late lines from earlier periods are included, so nothing is stranded. Sellers are skipped when they already have one for the period, owe nothing (refunds exceed sales), or are below the minimum.
  Repeating the generation creates nothing new.
- **Approve.** Re-adds the lines and refuses (`TOTALS_MISMATCH`) if anything differs. The generator can never approve (checked in the API and in the database).
- **Reject or cancel.** The lines are released (`settlement_items.active = false`) and go into the next settlement. The settlement stays as history.
- **Statement.** Lines by section (sales, delivery charges, refunds, adjustments), totals, payouts, the bank account (masked), the decision history; CSV download (audited).

## Payouts

- **Provider.** Only `MANUAL` is enabled: "Start payout" records a payout `PROCESSING` with reference `<settlement>-P<attempt>`; finance makes the bank transfer, then confirms it with the UTR.
  "Record a transfer already made" does both in one step. A provider can be added in `src/integrations/payouts.js` once approved.
- **No duplicates.** The settlement row is locked; the database allows one live payout per settlement and each UTR once (stored in capitals); the `Idempotency-Key` header replays the first payout.
- **Bank.** Paid only to a verified primary bank account; the account (bank, last four digits) is copied onto the payout.
- **Failure.** "Mark failed" (reason) sets the settlement `FAILED`; it can be sent again (a new attempt) or cancelled.
- **Reconciliation.** Paste bank statement lines (reference or settlement number, UTR, amount, date). Each line is matched: a payout in progress is completed and marked reconciled;
  a completed one with the same UTR is marked reconciled; anything else (not found, amount or UTR mismatch, duplicate UTR, failed payout) is reported and changes nothing.
  The statement name is kept on the payout (`reconciliation_ref`).
- **Exceptions.** Paid without a completed payout, payout amount differs, in progress for over 3 days, paid over 7 days ago and not reconciled, failed.

## Permissions

| Permission | Allows |
|---|---|
| `commissions.view` | Rules, ledger, commission reports |
| `commissions.manage` | Propose, change and end rules; post the ledger |
| `commissions.approve` | Approve or reject rules (never your own) |
| `settlements.view` | Overview, settlements, payouts, balances, settlement reports |
| `settlements.approve` | Generate, approve (never your own), reject, cancel |
| `settlements.mark_paid` | Start, confirm, fail and record payouts |
| `settlements.adjust` | Record and reverse adjustments |
| `payments.reconcile` | Reconciliation and bank statement matching |

Finance managers have all of these; the seeders add the new ones (`commissions.approve`, `settlements.adjust`). Every action is in the audit log with the person and the before and after values.

## Seller view

Storefront › seller dashboard › Earnings: summary (gross sales, refunds, commission, net earnings, pending settlement, payouts), settlement statements with every line and CSV download,
payout history with bank reference (UTR) and status, commission charged by rate, and the ledger filtered by kind and stage. Adjustments show their reason.
Rejected and cancelled settlements, staff names and the IFSC are not shown to sellers. Every query is limited to the signed-in seller.

## Reports

Admin › Reports adds: Ledger, Platform earnings (`commissions.view`), Settlements, Payouts and Seller balances (`settlements.view`), with CSV / XLSX export.

## Tests

- `apps/api/tests/finance/calculations.test.js`: pure calculations (rounding, bases, discount funding, rule choice, proportional and partial refunds, settlement totals, periods).
- `apps/api/tests/finance/marketplace.test.js`: rules with approval and versions, ledger posting, refunds, adjustments, settlement generation and decisions, payouts with idempotency and duplicate
  prevention, reconciliation, database guards (immutability), reports, seller isolation.
- Admin (`src/tests/finance.test.jsx`) and storefront label tests.
