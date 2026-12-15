import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import CustomerDetailPage from '../modules/customers/CustomerDetailPage.jsx';
import CustomersPage from '../modules/customers/CustomersPage.jsx';
import { mockApi, renderWithApp } from './render.jsx';

const page = (items, total = items.length) => ({ data: items, meta: { pagination: { page: 1, pageSize: 25, total, totalPages: Math.ceil(total / 25) || 1 } } });

describe('customers module', () => {
  it('lists customers and sends filters to the server', async () => {
    const calls = mockApi({ 'GET /admin/customers': () => page([{ id: 'c1', fullName: 'Asha', email: 'a@x.in', status: 'ACTIVE', orderCount: 2, totalSpentMinor: 150000 }]) });
    renderWithApp(<CustomersPage />, { permissions: ['customers.view'], route: '/customers?status=ACTIVE' });
    expect(await screen.findByRole('link', { name: 'Asha' })).toHaveAttribute('href', '/customers/c1');
    expect(screen.getByText('₹1,500')).toBeInTheDocument();
    expect(calls[0].url.searchParams.get('status')).toBe('ACTIVE');
    await userEvent.type(screen.getByRole('searchbox', { name: /search/i }), 'asha');
    await waitFor(() => expect(calls.at(-1).url.searchParams.get('q')).toBe('asha'));
  });

  it('suspends a customer only after a reason is given', async () => {
    const calls = mockApi({
      'GET /admin/customers/c1': () => ({ data: { id: 'c1', fullName: 'Asha', status: 'ACTIVE', createdAt: '2026-01-01', addresses: [], ordersByStatus: {}, tickets: { open: 0, total: 0 }, returns: 0, orderCount: 0, totalSpentMinor: 0 } }),
      'GET /admin/customers/c1/orders': () => page([]),
      'POST /admin/customers/c1/status': () => ({ data: { id: 'c1', status: 'SUSPENDED' } }),
    });
    renderWithApp(<Routes><Route path="/customers/:id" element={<CustomerDetailPage />} /></Routes>, { permissions: ['customers.view', 'customers.manage'], route: '/customers/c1' });
    await userEvent.click(await screen.findByRole('button', { name: 'Suspend account' }));
    const dialog = screen.getByRole('dialog');
    const confirm = within(dialog).getByRole('button', { name: 'Suspend' });
    expect(confirm).toBeDisabled();
    await userEvent.type(within(dialog).getByRole('textbox'), 'Chargeback fraud');
    await userEvent.click(confirm);
    await waitFor(() => expect(calls.some((c) => c.key === 'POST /admin/customers/c1/status')).toBe(true));
    expect(calls.find((c) => c.key === 'POST /admin/customers/c1/status').body).toEqual({ status: 'SUSPENDED', reason: 'Chargeback fraud' });
    expect(await screen.findByText(/suspended and signed out/)).toBeInTheDocument();
  });

  it('hides the suspend action without customers.manage', async () => {
    mockApi({
      'GET /admin/customers/c1': () => ({ data: { id: 'c1', fullName: 'Asha', status: 'ACTIVE', createdAt: '2026-01-01', addresses: [], ordersByStatus: {}, tickets: { open: 0, total: 0 }, returns: 0, orderCount: 0, totalSpentMinor: 0 } }),
      'GET /admin/customers/c1/orders': () => page([]),
    });
    renderWithApp(<Routes><Route path="/customers/:id" element={<CustomerDetailPage />} /></Routes>, { permissions: ['customers.view'], route: '/customers/c1' });
    expect(await screen.findByRole('heading', { name: 'Asha' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Suspend account' })).not.toBeInTheDocument();
  });
});
