import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import CmsPage from '../modules/cms/CmsPage.jsx';
import { mockApi, renderWithApp } from './render.jsx';

describe('content module', () => {
  it('shows only collections to a catalogue manager', async () => {
    mockApi({ 'GET /admin/collections': () => ({ data: [] }), 'GET /admin/categories': () => ({ data: [] }) });
    renderWithApp(<CmsPage />, { permissions: ['collections.manage'], route: '/cms' });
    expect(await screen.findByText('No collections yet')).toBeInTheDocument();
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Featured collections']);
  });

  it('publishes a policy only after legal approval is confirmed', async () => {
    const calls = mockApi({
      'GET /admin/cms/policies': () => ({ data: [{ key: 'return-policy', title: 'Returns', published: null, latest: { version: 1, status: 'DRAFT' }, versions: 1 }] }),
      'GET /admin/cms/policies/return-policy': () => ({ data: [{ id: 'v1', version: 1, title: 'Returns', body: 'Text of the policy.', status: 'DRAFT', updatedAt: '2026-12-01' }] }),
      'POST /admin/cms/policy-versions/v1/publish': () => ({ data: {} }),
    });
    renderWithApp(<CmsPage />, { permissions: ['cms.manage'], route: '/cms?tab=policies' });
    await userEvent.click(await screen.findByRole('button', { name: 'Versions' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Publish' }));
    const dialog = screen.getByRole('dialog', { name: 'Publish v1?' });
    const publish = within(dialog).getByRole('button', { name: 'Publish' });
    expect(publish).toBeDisabled();
    await userEvent.click(within(dialog).getByRole('checkbox'));
    await userEvent.click(publish);
    await waitFor(() => expect(calls.find((c) => c.key === 'POST /admin/cms/policy-versions/v1/publish')?.body).toEqual({ legallyApproved: true }));
  });

  it('reorders homepage sections', async () => {
    const sections = [{ id: 'a', key: 'hero', title: 'Hero', isVisible: true }, { id: 'b', key: 'categories', title: 'Categories', isVisible: true }];
    const calls = mockApi({ 'GET /admin/cms/homepage-sections': () => ({ data: sections }), 'PUT /admin/cms/homepage-sections/order': () => ({ data: [] }) });
    renderWithApp(<CmsPage />, { permissions: ['cms.manage'], route: '/cms?tab=sections' });
    await userEvent.click(await screen.findByRole('button', { name: 'Move Categories up' }));
    await waitFor(() => expect(calls.find((c) => c.key === 'PUT /admin/cms/homepage-sections/order')?.body).toEqual({ ids: ['b', 'a'] }));
  });
});
