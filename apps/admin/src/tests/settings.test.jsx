import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import SettingsPage from '../modules/settings/SettingsPage.jsx';
import { mockApi, renderWithApp } from './render.jsx';
import { useAuth } from '../auth/authStore.js';

const roles = [
  { code: 'SUPER_ADMIN', name: 'Super admin', scope: 'PLATFORM', description: 'All', permissions: ['cms.manage'] },
  { code: 'CONTENT_MANAGER', name: 'Content manager', scope: 'PLATFORM', description: 'CMS', permissions: ['cms.manage'] },
  { code: 'CUSTOMER', name: 'Customer', scope: 'CUSTOMER', description: '', permissions: [] },
];

describe('settings module', () => {
  it('creates an admin user with validated fields and chosen roles', async () => {
    const calls = mockApi({
      'GET /admin/roles': () => ({ data: roles }),
      'GET /admin/users': () => ({ data: [], meta: { pagination: { page: 1, pageSize: 25, total: 0, totalPages: 1 } } }),
      'POST /admin/users': () => [201, { data: {} }],
    });
    renderWithApp(<SettingsPage />, { permissions: ['users.manage', 'roles.manage'], route: '/settings' });
    await waitFor(() => expect(screen.getByRole('button', { name: 'New admin user' })).toBeEnabled());
    await userEvent.click(screen.getByRole('button', { name: 'New admin user' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).queryByText('Customer')).not.toBeInTheDocument();
    expect(within(dialog).getByRole('checkbox', { name: /Super admin/ })).toBeDisabled(); // only a super admin grants it
    await userEvent.type(within(dialog).getByLabelText(/Full name/), 'Asha Rao');
    await userEvent.type(within(dialog).getByLabelText(/Work e-mail/), 'asha@sakhicart.example');
    await userEvent.type(within(dialog).getByLabelText(/Temporary password/), 'short');
    await userEvent.click(within(dialog).getByRole('checkbox', { name: /Content manager/ }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create account' }));
    expect(await within(dialog).findByText('At least 12 characters.')).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText(/Temporary password/), '-long-enough-now');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create account' }));
    await waitFor(() => expect(calls.find((c) => c.key === 'POST /admin/users')?.body).toEqual({ fullName: 'Asha Rao', email: 'asha@sakhicart.example', password: 'short-long-enough-now', roles: ['CONTENT_MANAGER'] }));
  });

  it('lets only a super admin edit role permissions', async () => {
    mockApi({ 'GET /admin/roles': () => ({ data: roles }), 'GET /admin/permissions': () => ({ data: [{ code: 'cms.manage' }, { code: 'customers.view' }] }), 'PUT /admin/roles/CONTENT_MANAGER/permissions': () => ({ data: {} }) });
    renderWithApp(<SettingsPage />, { permissions: ['roles.manage'], route: '/settings?tab=roles' });
    expect(await screen.findByText('Content manager')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit permissions' })).not.toBeInTheDocument();
    useAuth.setState({ user: { id: 'me', fullName: 'Root', roles: ['SUPER_ADMIN'], permissions: ['roles.manage'] } });
    expect(await screen.findAllByRole('button', { name: 'Edit permissions' })).toHaveLength(1); // not for super admin itself, nor customers
  });

  it('saves a typed marketplace setting', async () => {
    const calls = mockApi({
      'GET /admin/settings': () => ({ data: [{ key: 'finance.settlement_hold_days', label: 'Days before earnings can be settled', group: 'Finance', description: 'Returns window.', type: 'number', value: 7, readOnly: false }] }),
      'PATCH /admin/settings/finance.settlement_hold_days': () => ({ data: {} }),
    });
    renderWithApp(<SettingsPage />, { permissions: ['settings.manage'], route: '/settings' });
    const input = await screen.findByLabelText('Days before earnings can be settled');
    await userEvent.clear(input);
    await userEvent.type(input, '10');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(calls.find((c) => c.key === 'PATCH /admin/settings/finance.settlement_hold_days')?.body).toEqual({ value: 10 }));
  });
});
