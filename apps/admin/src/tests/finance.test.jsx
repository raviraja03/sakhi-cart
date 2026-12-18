import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import FinancePage from '../modules/finance/FinancePage.jsx';
import SettlementPage from '../modules/finance/SettlementPage.jsx';
import { parseStatement } from '../modules/finance/labels.js';
import { mockApi, renderWithApp } from './render.jsx';

const empty = { data: [], meta: { pagination: { page: 1, pageSize: 25, total: 0, totalPages: 1 } } };
const periods = {
  cycle: 'FORTNIGHTLY', holdDays: 7, minimumPayoutMinor: 0, due: { periodStart: '2026-12-01', periodEnd: '2026-12-15' }, current: { periodStart: '2026-12-16', periodEnd: '2026-12-31' },
  periods: [{ periodStart: '2026-12-01', periodEnd: '2026-12-15', settlements: 0, netMinor: 0, paid: 0 }], ready: { sellers: 1, netMinor: 90000 }, open: { toApprove: 0, toPay: 0, processing: 0, failed: 0 },
};
const rule = (over) => ({
  id: 'r1', name: 'Default fee', scope: 'GLOBAL', categoryId: null, sellerId: null, rateBps: 1000, fixedFeeMinor: 0, basis: 'ITEM_PRICE_AFTER_DISCOUNT', priority: 0,
  effectiveFrom: '2026-12-01T00:00:00.000Z', effectiveTo: null, status: 'PENDING_APPROVAL', createdBy: 'Asha', createdById: 'other', entries: 0, inEffect: false, ...over,
});
const settlementRoute = <Routes><Route path="/finance/settlements/:id" element={<SettlementPage />} /></Routes>;
const settlement = (over) => ({
  id: 's1', settlementNumber: 'ST-1', seller: 'Meena', sellerId: 'x', periodStart: '2026-12-01', periodEnd: '2026-12-15', grossMinor: 100000, discountMinor: 0, commissionMinor: 10000,
  refundMinor: 0, adjustmentMinor: 0, netMinor: 90000, platformEarningMinor: 10000, entryCount: 1, terms: null, lines: [], sections: { sales: [], shipping: [], refunds: [], adjustments: [] },
  payouts: [], history: [], bank: { bankName: 'HDFC', accountHolderName: 'Meena', accountLast4: '1234', ifsc: 'HDFC0000001', verificationStatus: 'VERIFIED' }, createdById: 'me', ...over,
});

describe('finance module', () => {
  it('shows only the finance areas the role allows', async () => {
    mockApi({ 'GET /admin/finance/settlement-periods': () => ({ data: periods }), 'GET /admin/finance/settlements': () => empty });
    renderWithApp(<FinancePage />, { permissions: ['settlements.view'], route: '/finance?tab=settlements' });
    expect(await screen.findByText('No settlements yet')).toBeInTheDocument();
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Overview', 'Settlements', 'Payouts']);
  });

  it('proposes a commission rule in basis points and paise, for someone else to approve', async () => {
    const calls = mockApi({
      'GET /admin/finance/commission-rules': () => ({ data: [] }), 'GET /admin/categories': () => ({ data: [] }), 'GET /admin/sellers': () => empty,
      'POST /admin/finance/commission-rules': () => [201, { data: {} }],
    });
    renderWithApp(<FinancePage />, { permissions: ['commissions.view', 'commissions.manage'], route: '/finance?tab=rules' });
    expect(await screen.findByText('No commission rules yet')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Propose a rule' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/^Name/), 'Default platform fee');
    const rate = within(dialog).getByLabelText(/Commission/);
    await userEvent.clear(rate);
    await userEvent.type(rate, '12.5');
    const fixed = within(dialog).getByLabelText(/Fixed fee/);
    await userEvent.clear(fixed);
    await userEvent.type(fixed, '2');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Propose rule' }));
    await waitFor(() => expect(calls.find((c) => c.key === 'POST /admin/finance/commission-rules')?.body).toMatchObject({ name: 'Default platform fee', scope: 'GLOBAL', rateBps: 1250, fixedFeeMinor: 200 }));
  });

  it('lets an approver approve someone else’s rule but not their own, and changes an approved rule as a new version', async () => {
    const calls = mockApi({
      'GET /admin/finance/commission-rules': () => ({ data: [rule({ id: 'mine', name: 'My proposal', createdById: 'me' }), rule({ id: 'theirs', name: 'Their proposal' }), rule({ id: 'live', name: 'Live fee', status: 'ACTIVE', inEffect: true })] }),
      'POST /admin/finance/commission-rules/theirs/approve': () => ({ data: {} }),
      'GET /admin/categories': () => ({ data: [] }), 'GET /admin/sellers': () => empty,
      'PATCH /admin/finance/commission-rules/live': () => ({ data: {} }),
    });
    renderWithApp(<FinancePage />, { permissions: ['commissions.view', 'commissions.manage', 'commissions.approve'], route: '/finance?tab=rules' });
    const mine = (await screen.findByText('My proposal')).closest('tr');
    expect(within(mine).getByRole('button', { name: 'Approve' })).toBeDisabled();
    await userEvent.click(within(screen.getByText('Their proposal').closest('tr')).getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(calls.some((c) => c.key === 'POST /admin/finance/commission-rules/theirs/approve')).toBe(true));
    const live = screen.getByText('Live fee').closest('tr');
    expect(within(live).queryByRole('button', { name: 'Edit' })).toBeNull();
    await userEvent.click(within(live).getByRole('button', { name: 'Change' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).queryByLabelText(/Applies to/)).toBeNull();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Send for approval' }));
    await waitFor(() => {
      const body = calls.find((c) => c.key === 'PATCH /admin/finance/commission-rules/live')?.body;
      expect(body).toMatchObject({ name: 'Live fee', rateBps: 1000 });
      expect(body).not.toHaveProperty('scope');
    });
  });

  it('records a deduction as a negative adjustment with its reason', async () => {
    const calls = mockApi({
      'GET /admin/finance/balances': () => ({ data: [] }), 'GET /admin/finance/refunds-not-charged': () => ({ data: [] }), 'GET /admin/finance/ledger': () => empty,
      'GET /admin/sellers': () => ({ ...empty, data: [{ id: 'sel1', displayName: 'Meena Crafts' }] }), 'POST /admin/finance/adjustments': () => [201, { data: {} }],
    });
    renderWithApp(<FinancePage />, { permissions: ['commissions.view', 'settlements.adjust'], route: '/finance?tab=ledger' });
    await userEvent.click(await screen.findByRole('button', { name: 'Record adjustment' }));
    const dialog = screen.getByRole('dialog');
    await within(dialog).findByRole('option', { name: 'Meena Crafts' });
    await userEvent.selectOptions(within(dialog).getByLabelText(/^Seller/), 'sel1');
    await userEvent.selectOptions(within(dialog).getByLabelText('Direction'), 'DEBIT');
    await userEvent.type(within(dialog).getByLabelText(/Amount/), '150.50');
    await userEvent.selectOptions(within(dialog).getByLabelText('Kind'), 'PENALTY');
    await userEvent.type(within(dialog).getByLabelText(/^Reason/), 'Late dispatch on three orders');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Record adjustment' }));
    await waitFor(() => expect(calls.find((c) => c.key === 'POST /admin/finance/adjustments')?.body).toEqual({ sellerId: 'sel1', amountMinor: -15050, kind: 'PENALTY', reason: 'Late dispatch on three orders' }));
  });

  it('does not let the generator approve their own settlement', async () => {
    mockApi({ 'GET /admin/finance/settlements/s1': () => ({ data: settlement({ status: 'PENDING_APPROVAL' }) }) });
    renderWithApp(settlementRoute, { permissions: ['settlements.view', 'settlements.approve'], route: '/finance/settlements/s1' });
    expect(await screen.findByRole('button', { name: 'Approve' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Reject' })).toBeEnabled();
  });

  it('starts a payout with an idempotency key, then confirms it with the UTR', async () => {
    const calls = mockApi({
      'GET /admin/finance/settlements/s1': () => ({ data: settlement({ status: 'APPROVED', createdById: 'other' }) }),
      'POST /admin/finance/settlements/s1/payout': (_u, init) => { calls.key = init.headers['Idempotency-Key']; return [201, { data: {} }]; },
    });
    const { unmount } = renderWithApp(settlementRoute, { permissions: ['settlements.view', 'settlements.mark_paid'], route: '/finance/settlements/s1' });
    await userEvent.click(await screen.findByRole('button', { name: 'Start payout' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Start payout' }));
    await waitFor(() => expect(calls.key).toMatch(/^[A-Za-z0-9_-]{8,}$/));
    unmount();

    const live = { id: 'p1', attempt: 1, amountMinor: 90000, status: 'PROCESSING', reference: 'ST-1-P1', provider: 'MANUAL' };
    const calls2 = mockApi({
      'GET /admin/finance/settlements/s1': () => ({ data: settlement({ status: 'PROCESSING', createdById: 'other', payouts: [live] }) }),
      'POST /admin/finance/payouts/p1/complete': () => ({ data: {} }),
    });
    renderWithApp(settlementRoute, { permissions: ['settlements.view', 'settlements.mark_paid'], route: '/finance/settlements/s1' });
    expect(screen.queryByRole('button', { name: 'Start payout' })).toBeNull();
    await userEvent.click(await screen.findByRole('button', { name: 'Confirm paid' }));
    await userEvent.type(within(screen.getByRole('dialog')).getByLabelText(/UTR/), 'SBIN26350012345');
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Mark paid' }));
    await waitFor(() => expect(calls2.find((c) => c.key === 'POST /admin/finance/payouts/p1/complete')?.body).toEqual({ utr: 'SBIN26350012345' }));
  });

  it('will not start a payout to an unverified bank account', async () => {
    mockApi({ 'GET /admin/finance/settlements/s1': () => ({ data: settlement({ status: 'APPROVED', createdById: 'other', bank: { ...settlement().bank, verificationStatus: 'PENDING' } }) }) });
    renderWithApp(settlementRoute, { permissions: ['settlements.view', 'settlements.mark_paid'], route: '/finance/settlements/s1' });
    expect(await screen.findByRole('button', { name: 'Start payout' })).toBeDisabled();
  });
});

describe('bank statement parsing', () => {
  it('reads reference, UTR, rupees and an optional date, skipping a header line', () => {
    const { lines, problems } = parseStatement('Reference,UTR,Amount,Date\nST-1-P1, hdfc26350012345, 9000.50, 2026-12-16\nST-2\tICIC000111\t12\n');
    expect(problems).toEqual([]);
    expect(lines).toEqual([
      { reference: 'ST-1-P1', utr: 'HDFC26350012345', amountMinor: 900050, paidOn: '2026-12-16' },
      { reference: 'ST-2', utr: 'ICIC000111', amountMinor: 1200 },
    ]);
  });

  it('reports incomplete lines', () => {
    expect(parseStatement('ST-1-P1, HDFC123456, 100\nST-2, , 5').problems).toEqual(['Line 2: needs a reference, a UTR and an amount.']);
  });
});
