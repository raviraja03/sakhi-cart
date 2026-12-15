import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import OrderDetailPage from '../modules/orders/OrderDetailPage.jsx';
import OrdersPage from '../modules/orders/OrdersPage.jsx';
import { mockApi, renderWithApp } from './render.jsx';

const order = (over = {}) => ({
  id: 'o1', orderNumber: 'SC100001', status: 'CONFIRMED', paymentStatus: 'PAID', paymentMethod: 'ONLINE', placedAt: '2026-12-10T10:00:00Z', canCancel: true,
  subtotalMinor: 100000, discountMinor: 0, shippingMinor: 0, taxMinor: 0, totalMinor: 100000, capturedMinor: 100000, refundableMinor: 100000,
  customer: { id: 'c1', name: 'Kavya' }, shippingAddress: null, payments: [], returns: [], history: [],
  sellerOrders: [{ id: 'so1', sellerName: 'Meena Weavers', status: 'PENDING', items: [{ id: 'i1', title: 'Cushion', sku: 'CU-1', quantity: 2, unitPriceMinor: 50000, lineTotalMinor: 100000, status: 'ACTIVE' }], shipments: [] }],
  refunds: [], ...over,
});
const detail = (perms, o = order(), extra = {}) => {
  const calls = mockApi({ 'GET /admin/orders/o1': () => ({ data: o }), ...extra });
  renderWithApp(<Routes><Route path="/orders/:id" element={<OrderDetailPage />} /></Routes>, { permissions: perms, route: '/orders/o1' });
  return calls;
};

describe('orders module', () => {
  it('filters "to fulfil" as confirmed and processing orders', async () => {
    const calls = mockApi({ 'GET /admin/orders': () => ({ data: [], meta: { pagination: { page: 1, pageSize: 25, total: 0, totalPages: 1 } } }) });
    renderWithApp(<OrdersPage />, { permissions: ['orders.view'], route: '/orders?status=TO_FULFIL' });
    expect(await screen.findByText('No orders match')).toBeInTheDocument();
    expect(calls[0].url.searchParams.getAll('status')).toEqual(['CONFIRMED', 'PROCESSING']);
  });

  it('cancels with a reason and reports the refund that was requested', async () => {
    const calls = detail(['orders.view', 'orders.cancel'], order(), { 'POST /admin/orders/o1/cancel': () => ({ data: { id: 'o1', status: 'CANCELLED', refundRequestedMinor: 100000 } }) });
    await userEvent.click(await screen.findByRole('button', { name: 'Cancel order' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByRole('textbox'), 'Customer changed address');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel order' }));
    expect(await screen.findByText(/refund of ₹1,000 is waiting for finance/)).toBeInTheDocument();
    expect(calls.find((c) => c.key === 'POST /admin/orders/o1/cancel').body).toEqual({ reason: 'Customer changed address' });
  });

  it('caps a refund request at the refundable amount', async () => {
    const calls = detail(['orders.view', 'orders.manage'], order({ refundableMinor: 40000 }), { 'POST /admin/orders/o1/refunds': () => [201, { data: {} }] });
    await userEvent.click(await screen.findByRole('button', { name: 'Request refund' }));
    const dialog = screen.getByRole('dialog');
    const amount = within(dialog).getByLabelText(/Amount/);
    await userEvent.clear(amount);
    await userEvent.type(amount, '500');
    await userEvent.type(within(dialog).getByLabelText(/Reason/), 'Late delivery goodwill');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Request refund' }));
    expect(await within(dialog).findByText('Enter an amount up to ₹400.')).toBeInTheDocument();
    await userEvent.clear(amount);
    await userEvent.type(amount, '250.50');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Request refund' }));
    await waitFor(() => expect(calls.find((c) => c.key === 'POST /admin/orders/o1/refunds')?.body).toEqual({ amountMinor: 25050, reason: 'Late delivery goodwill' }));
  });

  it('does not let a finance user approve a refund they requested', async () => {
    detail(['orders.view', 'refunds.approve'], order({ refunds: [
      { id: 'r1', amountMinor: 1000, reason: 'Mine', status: 'REQUESTED', requestedById: 'me', requestedBy: 'Test Admin', createdAt: '2026-12-10' },
      { id: 'r2', amountMinor: 2000, reason: 'Theirs', status: 'REQUESTED', requestedById: 'other', requestedBy: 'Asha', createdAt: '2026-12-10' },
    ] }));
    const approve = await screen.findAllByRole('button', { name: 'Approve' });
    expect(approve[0]).toBeDisabled();
    expect(approve[1]).toBeEnabled();
  });
});
