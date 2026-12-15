import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import SellerDetailPage from '../modules/sellers/SellerDetailPage.jsx';
import SellersPage from '../modules/sellers/SellersPage.jsx';
import { mockApi, renderWithApp } from './render.jsx';

const seller = (over = {}) => ({
  id: 's1', applicationStatus: 'UNDER_REVIEW', statusReason: null, submittedAt: '2026-12-01T10:00:00Z',
  profile: { displayName: 'Meena Weavers', sellerType: 'SHG', district: 'Jaipur', state: 'Rajasthan', categories: [] },
  documents: [{ id: 'd1', documentType: 'IDENTITY_PROOF', filename: 'id.pdf', sizeBytes: 2048, reviewStatus: 'PENDING' }],
  requirements: [{ type: 'IDENTITY_PROOF', label: 'Identity proof', required: true, reviewStatus: 'PENDING' }],
  completion: { items: [] }, bank: null, members: [], history: [], ...over,
});
const detail = (perms) => renderWithApp(<Routes><Route path="/sellers/:id" element={<SellerDetailPage />} /></Routes>, { permissions: perms, route: '/sellers/s1' });

describe('sellers module', () => {
  it('opens on the verification queue', async () => {
    const calls = mockApi({ 'GET /admin/sellers': () => ({ data: [{ id: 's1', displayName: 'Meena Weavers', sellerType: 'SHG', applicationStatus: 'SUBMITTED' }], meta: { pagination: { page: 1, pageSize: 25, total: 1, totalPages: 1 } } }) });
    renderWithApp(<SellersPage />, { permissions: ['sellers.view'], route: '/sellers' });
    expect(await screen.findByRole('link', { name: 'Meena Weavers' })).toBeInTheDocument();
    expect(calls[0].url.searchParams.get('applicationStatus')).toBe('SUBMITTED');
  });

  it('blocks approval until required documents are approved, and approves a document', async () => {
    const calls = mockApi({
      'GET /admin/sellers/s1': () => ({ data: seller() }),
      'POST /admin/sellers/s1/documents/d1/review': () => ({ data: {} }),
    });
    detail(['sellers.view', 'sellers.review', 'sellers.approve']);
    expect(await screen.findByRole('button', { name: 'Approve seller' })).toBeDisabled();
    expect(screen.getByText(/Approval is blocked until: Identity proof approved/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Approve id.pdf' }));
    await waitFor(() => expect(calls.find((c) => c.key === 'POST /admin/sellers/s1/documents/d1/review')?.body).toEqual({ decision: 'APPROVED' }));
  });

  it('requires a reason to reject, and shows only the actions the role allows', async () => {
    const calls = mockApi({ 'GET /admin/sellers/s1': () => ({ data: seller({ applicationStatus: 'SUBMITTED' }) }), 'POST /admin/sellers/s1/reject': () => ({ data: {} }) });
    detail(['sellers.view', 'sellers.approve']);
    await userEvent.click(await screen.findByRole('button', { name: 'Reject application' }));
    expect(screen.queryByRole('button', { name: 'Start review' })).not.toBeInTheDocument(); // needs sellers.review
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByRole('textbox'), 'Documents are for a different group.');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reject application' }));
    await waitFor(() => expect(calls.find((c) => c.key === 'POST /admin/sellers/s1/reject')?.body).toEqual({ note: 'Documents are for a different group.' }));
  });
});
