import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import GiVerificationDetailPage from '../modules/gi/GiVerificationDetailPage.jsx';
import GiVerificationsPage from '../modules/gi/GiVerificationsPage.jsx';
import { MODULE_ROUTES } from '../modules/routes.js';
import { mockApi, renderWithApp } from './render.jsx';

const PERMS = ['products.verify_claims', 'products.view', 'sellers.view'];
const item = (over = {}) => ({
  id: 'c1', status: 'PENDING', giName: 'Banaras Brocades and Sarees', referenceCode: null, origin: 'Varanasi', submittedAt: '2026-12-01T10:00:00Z',
  reviewedAt: null, validUntil: null, badgeActive: false, reviewer: null,
  product: { id: 'p1', title: 'Banarasi saree', slug: 'banarasi-saree', status: 'ACTIVE', imageUrl: null }, seller: { id: 's1', name: 'Meena Weavers' }, ...over,
});
const COUNTS = { UNVERIFIED: 0, PENDING: 1, UNDER_REVIEW: 1, CORRECTION_REQUIRED: 1, VERIFIED: 2, REJECTED: 0, WITHDRAWN: 0, OPEN: 2 };
const page = (data) => ({ data, meta: { counts: COUNTS, pagination: { page: 1, pageSize: 25, total: data.length, totalPages: 1 } } });

const checklist = (missing = []) => ['giName', 'origin', 'evidence', 'validity'].map((key) => ({ key, label: key, done: !missing.includes(key) }));
const caseFile = (claimOver = {}) => ({
  claim: {
    id: 'c1', type: 'GI', label: 'GI Tag', status: 'PENDING', giName: 'Banaras Brocades and Sarees', originPlace: 'Varanasi', originRegion: null,
    referenceCode: null, giProprietor: 'Banaras Weavers Association', giAuthorisedUser: 'Meena Devi', giAuthorisedUserNumber: 'AU-123',
    validUntil: null, claimText: null, reviewNote: null, submittedAt: '2026-12-01T10:00:00Z', reviewedAt: null, verifiedAt: null, badgeActive: false,
    onboardingDocumentId: null, evidence: [{ id: 'e1', filename: 'gi-certificate.pdf' }], reviewFlow: true,
    checklist: checklist(), ...claimOver,
  },
  product: { id: 'p1', title: 'Banarasi saree', slug: 'banarasi-saree', status: 'ACTIVE', category: 'Sarees', craft: 'Weaving', region: 'Varanasi' },
  seller: { id: 's1', name: 'Meena Weavers', status: 'ACTIVE', type: 'SHG', district: 'Varanasi', state: 'Uttar Pradesh' },
  history: [
    { id: 'h1', fromStatus: 'UNVERIFIED', toStatus: 'PENDING', note: null, internal: false, by: 'Meena Devi', at: '2026-12-01T10:00:00Z' },
    { id: 'h0', fromStatus: null, toStatus: 'UNVERIFIED', note: 'Checked offline', internal: true, by: 'Reviewer', at: '2026-11-30T10:00:00Z' },
  ],
});

const openCase = (perms, data = caseFile()) => {
  const base = '/admin/products/p1/claims/c1';
  const calls = mockApi({
    'GET /admin/gi-verifications/c1': () => ({ data }),
    [`POST ${base}/start-review`]: () => ({ data: {} }),
    [`POST ${base}/verify`]: () => ({ data: {} }),
    [`POST ${base}/request-correction`]: () => ({ data: {} }),
    [`POST ${base}/reject`]: () => ({ data: {} }),
    'GET /admin/products/p1/evidence/e1/file': () => ({ data: {} }),
  });
  renderWithApp(<Routes><Route path="/gi-verifications/:id" element={<GiVerificationDetailPage />} /></Routes>, { permissions: perms, route: '/gi-verifications/c1' });
  return calls;
};

describe('GI verification module', () => {
  it('is open only to roles with products.verify_claims', () => {
    for (const path of ['gi-verifications', 'gi-verifications/:id']) {
      expect(MODULE_ROUTES.find((r) => r.path === path)?.any).toEqual(['products.verify_claims']);
    }
  });

  it('opens on the open queue with counts, and filters and searches through the API', async () => {
    const calls = mockApi({ 'GET /admin/gi-verifications': (u) => page(u.searchParams.get('status') === 'VERIFIED' ? [item({ id: 'c2', status: 'VERIFIED', badgeActive: true })] : [item()]) });
    renderWithApp(<GiVerificationsPage />, { permissions: PERMS, route: '/gi-verifications' });
    expect(await screen.findByRole('link', { name: 'Banarasi saree' })).toHaveAttribute('href', '/gi-verifications/c1');
    expect(calls[0].url.searchParams.get('status')).toBe('OPEN');
    expect(screen.getByRole('tab', { name: /To review/ })).toHaveTextContent('2');
    expect(screen.getByText('Pending')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('tab', { name: /Approved/ }));
    await waitFor(() => expect(calls.at(-1).url.searchParams.get('status')).toBe('VERIFIED'));
    await userEvent.click(screen.getByRole('tab', { name: 'All' }));
    await waitFor(() => expect(calls.at(-1).url.searchParams.has('status')).toBe(false));

    await userEvent.type(screen.getByRole('searchbox', { name: /Search by product, seller or GI name/ }), 'Banaras');
    await waitFor(() => expect(calls.at(-1).url.searchParams.get('q')).toBe('Banaras'));
  });

  it('shows the application, private details, documents and full history', async () => {
    openCase(PERMS);
    expect(await screen.findByRole('heading', { name: 'Banaras Brocades and Sarees' })).toBeInTheDocument();
    for (const text of ['Banaras Weavers Association', 'Meena Devi', 'AU-123', 'Not given', 'gi-certificate.pdf', 'Checked offline', 'Internal']) {
      expect(screen.getAllByText(text).length).toBeGreaterThan(0);
    }
    expect(screen.getByRole('link', { name: 'Open seller' })).toHaveAttribute('href', '/sellers/s1');
  });

  it('starts a review and approves with a validity date', async () => {
    const calls = openCase(PERMS);
    await userEvent.click(await screen.findByRole('button', { name: 'Start review' }));
    await waitFor(() => expect(calls.some((c) => c.key === 'POST /admin/products/p1/claims/c1/start-review')).toBe(true));
    await userEvent.click(screen.getByRole('button', { name: 'Approve' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/Valid until/), '2030-03-31');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(calls.find((c) => c.key === 'POST /admin/products/p1/claims/c1/verify')?.body).toEqual({ validUntil: '2030-03-31' }));
  });

  it('requires remarks to request a correction and a reason to reject', async () => {
    const calls = openCase(PERMS);
    await userEvent.click(await screen.findByRole('button', { name: 'Request correction' }));
    let dialog = screen.getByRole('dialog');
    const send = within(dialog).getByRole('button', { name: 'Request correction' });
    expect(send).toBeDisabled();
    await userEvent.type(within(dialog).getByLabelText(/Remarks/), 'Upload the registration certificate.');
    await userEvent.click(send);
    await waitFor(() => expect(calls.find((c) => c.key === 'POST /admin/products/p1/claims/c1/request-correction')?.body).toEqual({ remarks: 'Upload the registration certificate.' }));

    await userEvent.click(screen.getByRole('button', { name: 'Reject' }));
    dialog = screen.getByRole('dialog');
    const confirm = within(dialog).getByRole('button', { name: 'Reject' });
    expect(confirm).toBeDisabled();
    await userEvent.type(within(dialog).getByLabelText(/Reason/), 'Not a registered GI product.');
    await userEvent.click(confirm);
    await waitFor(() => expect(calls.find((c) => c.key === 'POST /admin/products/p1/claims/c1/reject')?.body).toEqual({ reason: 'Not a registered GI product.' }));
  });

  it('does not offer approval while the checklist is incomplete', async () => {
    openCase(PERMS, caseFile({ evidence: [], checklist: checklist(['evidence']) }));
    expect(await screen.findByRole('button', { name: 'Approve' })).toBeDisabled();
    expect(screen.getByText('No documents uploaded.')).toBeInTheDocument();
    expect(screen.getByText(/At least one document/).closest('li')).toHaveTextContent('missing');
    expect(screen.getByText(/GI name given/).closest('li')).toHaveTextContent('done');
  });

  it('offers only revoking on an approved application, and no actions once closed', async () => {
    openCase(PERMS, caseFile({ status: 'VERIFIED', badgeActive: true, verifiedAt: '2026-12-02T10:00:00Z' }));
    expect(await screen.findByRole('button', { name: 'Revoke approval' })).toBeInTheDocument();
    expect(screen.getByText('Badge shown on the storefront')).toBeInTheDocument();
    for (const name of ['Approve', 'Request correction', 'Start review']) expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
  });

  it('shows an expired approval without the storefront badge note', async () => {
    openCase(PERMS, caseFile({ status: 'VERIFIED', badgeActive: false, validUntil: '2025-01-01' }));
    expect(await screen.findByText('Approved · expired')).toBeInTheDocument();
    expect(screen.queryByText('Badge shown on the storefront')).not.toBeInTheDocument();
  });

  it('shows an approval without GI details (from before Phase 5) as incomplete, not expired, and without the badge note', async () => {
    openCase(PERMS, caseFile({ status: 'VERIFIED', badgeActive: false, validUntil: null, giName: null, originPlace: null, verifiedAt: '2025-01-01T10:00:00Z' }));
    expect(await screen.findByText('Approved · GI details incomplete, no badge')).toBeInTheDocument();
    expect(screen.queryByText('Approved · expired')).not.toBeInTheDocument();
    expect(screen.queryByText('Badge shown on the storefront')).not.toBeInTheDocument();
  });

  it('hides product and seller links from a reviewer without those permissions', async () => {
    openCase(['products.verify_claims'], caseFile({ status: 'WITHDRAWN' }));
    expect(await screen.findByText('Withdrawn')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Open seller' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Open product' })).not.toBeInTheDocument();
    for (const name of ['Approve', 'Reject', 'Revoke approval']) expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
  });
});
