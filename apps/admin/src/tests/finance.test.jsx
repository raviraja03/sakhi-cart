import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import FinancePage from '../modules/finance/FinancePage.jsx';
import SettlementPage from '../modules/finance/SettlementPage.jsx';
import { mockApi, renderWithApp } from './render.jsx';

const empty = { data: [], meta: { pagination: { page: 1, pageSize: 25, total: 0, totalPages: 1 } } };

describe('finance module', () => {
  it('shows only the finance areas the role allows', async () => {
    mockApi({ 'GET /admin/finance/settlements': () => empty });
    renderWithApp(<FinancePage />, { permissions: ['settlements.view'], route: '/finance' });
    expect(await screen.findByText('No settlements yet')).toBeInTheDocument();
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Settlements', 'Payouts']);
  });

  it('creates a commission rule as basis points and paise', async () => {
    const calls = mockApi({
      'GET /admin/finance/commission-rules': () => ({ data: [] }), 'GET /admin/finance/commissions': () => empty,
      'GET /admin/categories': () => ({ data: [] }), 'GET /admin/sellers': () => empty, 'POST /admin/finance/commission-rules': () => [201, { data: {} }],
    });
    renderWithApp(<FinancePage />, { permissions: ['commissions.view', 'commissions.manage'], route: '/finance?tab=commissions' });
    expect(await screen.findByText('No commission rules yet')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'New rule' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/^Name/), 'Default platform fee');
    const rate = within(dialog).getByLabelText(/Commission/);
    await userEvent.clear(rate);
    await userEvent.type(rate, '12.5');
    const fixed = within(dialog).getByLabelText(/Fixed fee/);
    await userEvent.clear(fixed);
    await userEvent.type(fixed, '2');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save rule' }));
    await waitFor(() => expect(calls.find((c) => c.key === 'POST /admin/finance/commission-rules')?.body).toMatchObject({ name: 'Default platform fee', scope: 'GLOBAL', rateBps: 1250, fixedFeeMinor: 200 }));
  });

  it('does not let the generator approve their own settlement, and records a payout with its UTR', async () => {
    const settlement = (over) => ({ id: 's1', settlementNumber: 'ST-1', seller: 'Meena', periodStart: '2026-12-01', periodEnd: '2026-12-15', grossMinor: 100000, commissionMinor: 10000, netMinor: 90000, adjustmentMinor: 0, items: [], payouts: [], bank: null, createdById: 'me', ...over });
    mockApi({ 'GET /admin/finance/settlements/s1': () => ({ data: settlement({ status: 'DRAFT' }) }) });
    const { unmount } = renderWithApp(<Routes><Route path="/finance/settlements/:id" element={<SettlementPage />} /></Routes>, { permissions: ['settlements.view', 'settlements.approve'], route: '/finance/settlements/s1' });
    expect(await screen.findByRole('button', { name: 'Approve' })).toBeDisabled();
    unmount();
    const calls = mockApi({ 'GET /admin/finance/settlements/s1': () => ({ data: settlement({ status: 'APPROVED', createdById: 'other' }) }), 'POST /admin/finance/settlements/s1/pay': () => ({ data: {} }) });
    renderWithApp(<Routes><Route path="/finance/settlements/:id" element={<SettlementPage />} /></Routes>, { permissions: ['settlements.view', 'settlements.mark_paid'], route: '/finance/settlements/s1' });
    await userEvent.click(await screen.findByRole('button', { name: 'Record payout' }));
    await userEvent.type(within(screen.getByRole('dialog')).getByLabelText(/UTR/), 'SBIN26350012345');
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Mark paid' }));
    await waitFor(() => expect(calls.find((c) => c.key === 'POST /admin/finance/settlements/s1/pay')?.body).toEqual({ utr: 'SBIN26350012345' }));
  });
});
