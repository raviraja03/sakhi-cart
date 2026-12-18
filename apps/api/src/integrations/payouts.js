/**
 * Payout providers: how money reaches a seller's bank account.
 *
 * No payout provider (RazorpayX, Cashfree Payouts, a bank's API) has been approved by the business yet (TRD 18), so the
 * only provider is MANUAL, a controlled workflow:
 *   1. Finance initiates the payout in the admin panel: the payout is PROCESSING with a reference (settlement number and
 *      attempt), and the settlement cannot be paid twice (the database allows one live payout per settlement).
 *   2. Someone transfers the amount from the company bank account to the seller's verified account (shown masked).
 *   3. Finance records the bank's transfer reference (UTR): the payout is COMPLETED and the settlement PAID. A UTR can be
 *      recorded once only. If the transfer fails, the payout is marked FAILED with the reason and can be sent again.
 *   4. Bank statement lines are matched to payouts (reconciliation), recording the statement reference.
 *
 * An approved provider is added here with the same shape: `send()` starts the transfer and returns the provider's
 * reference and status; its confirmations then arrive by signed webhook and complete or fail the payout.
 */

const manual = {
  name: 'MANUAL',
  automatic: false,
  label: 'Manual bank transfer, confirmed with the UTR',
  async send({ settlementNumber, attempt }) {
    return { status: 'PROCESSING', reference: `${settlementNumber}-P${attempt}` };
  },
};

export function payoutProvider() {
  return manual;
}
