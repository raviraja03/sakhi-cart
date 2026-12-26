import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import ProductDetailPage from '../modules/products/ProductDetailPage.jsx';
import ProductsPage from '../modules/products/ProductsPage.jsx';
import { mockApi, renderWithApp } from './render.jsx';

const product = (over = {}) => ({
  id: 'p1', slug: 'dabu', title: 'Dabu cushion', status: 'PENDING_REVIEW', seller: { id: 's1', displayName: 'Meena Weavers', status: 'ACTIVE' },
  priceMinor: 79900, materials: ['cotton'], tags: [], media: [], variants: [], history: [], resumeSaleOnApproval: true,
  claims: [{ id: 'k1', type: 'ODOP', label: 'ODOP', status: 'PENDING', evidence: [{ id: 'e1', filename: 'odop.pdf' }] }], ...over,
});
const detail = (perms, p = product()) => {
  const calls = mockApi({
    'GET /admin/products/p1': () => ({ data: p }),
    'POST /admin/products/p1/approve': () => ({ data: { ...p, status: 'ACTIVE' } }),
    'POST /admin/products/p1/claims/k1/verify': () => ({ data: {} }),
  });
  renderWithApp(<Routes><Route path="/products/:id" element={<ProductDetailPage />} /></Routes>, { permissions: perms, route: '/products/p1' });
  return calls;
};

describe('products module', () => {
  it('opens on the review queue with counts', async () => {
    const calls = mockApi({ 'GET /admin/products': () => ({ data: [{ id: 'p1', title: 'Dabu cushion', status: 'PENDING_REVIEW', priceMinor: 79900, pendingClaims: 1, seller: { id: 's1', displayName: 'Meena', status: 'ACTIVE' } }], meta: { queue: { pendingReview: 1, pendingClaims: 1 }, pagination: { page: 1, pageSize: 25, total: 1, totalPages: 1 } } }) });
    renderWithApp(<ProductsPage />, { permissions: ['products.view'], route: '/products' });
    expect(await screen.findByRole('link', { name: 'Dabu cushion' })).toBeInTheDocument();
    expect(calls[0].url.searchParams.get('status')).toBe('PENDING_REVIEW');
    expect(screen.getByText('1 to verify')).toBeInTheDocument();
  });

  it('approves with the put-on-sale choice pre-ticked for a product that was on sale', async () => {
    const calls = detail(['products.view', 'products.approve', 'products.moderate']);
    await userEvent.click(await screen.findByRole('button', { name: 'Approve' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('checkbox', { name: /Put it on sale now/ })).toBeChecked();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(calls.find((c) => c.key === 'POST /admin/products/p1/approve')?.body).toEqual({ publish: true }));
  });

  it('verifies claims only with products.verify_claims', async () => {
    const calls = detail(['products.view', 'products.verify_claims']);
    await userEvent.click(await screen.findByRole('button', { name: 'Verify' }));
    await waitFor(() => expect(calls.some((c) => c.key === 'POST /admin/products/p1/claims/k1/verify')).toBe(true));
    expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument();
  });

  it('sends GI claims to the GI verification page instead of verifying them here', async () => {
    detail(['products.view', 'products.verify_claims'], product({ claims: [{ id: 'k9', type: 'GI', label: 'GI Tag', status: 'PENDING', reviewFlow: true, evidence: [] }] }));
    expect(await screen.findByRole('link', { name: 'Review in GI verification' })).toHaveAttribute('href', '/gi-verifications/k9');
    expect(screen.queryByRole('button', { name: 'Verify' })).not.toBeInTheDocument();
  });

  it('hides moderation actions from a read-only role', async () => {
    detail(['products.view']);
    expect(await screen.findByRole('heading', { name: 'Dabu cushion' })).toBeInTheDocument();
    for (const name of ['Approve', 'Reject', 'Correct details', 'Verify']) expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
  });
});
