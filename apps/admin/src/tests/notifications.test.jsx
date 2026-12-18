import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import NotificationsPage from '../modules/notifications/NotificationsPage.jsx';
import TemplatePage from '../modules/notifications/TemplatePage.jsx';
import EnquiryPage from '../modules/service/EnquiryPage.jsx';
import { mockApi, renderWithApp } from './render.jsx';

const events = [
  {
    code: 'auth.otp', name: 'One-time sign-in code', audience: 'CUSTOMER', essential: true, locked: true, allowedChannels: ['EMAIL', 'SMS'], channels: ['EMAIL', 'SMS'], isEnabled: true, variables: ['code'],
    templates: [{ channel: 'EMAIL', approved: { id: 'te', version: 1 }, open: null }, { channel: 'SMS', approved: { id: 'ts', version: 1 }, open: null }],
  },
  {
    code: 'order.confirmed', name: 'Order confirmation', audience: 'CUSTOMER', essential: true, locked: false, allowedChannels: ['EMAIL', 'SMS', 'WHATSAPP', 'IN_APP'], channels: ['EMAIL', 'SMS', 'IN_APP'], isEnabled: true, variables: ['orderNumber'],
    templates: ['EMAIL', 'SMS', 'WHATSAPP', 'IN_APP'].map((channel) => ({ channel, approved: { id: `o-${channel}`, version: 1 }, open: channel === 'SMS' ? { id: 'o-sms-2', version: 2, status: 'PENDING_APPROVAL' } : null })),
  },
];

const template = (over = {}) => ({
  id: 't2', event: 'order.confirmed', channel: 'EMAIL', locale: 'en', version: 2, status: 'PENDING_APPROVAL', subject: 'Order {{orderNumber}}', body: 'Hello {{name}}', providerTemplateId: null,
  createdBy: { id: 'u-author', name: 'Meena' }, approvedBy: null, builtIn: false, used: 0, variables: { name: 'Asha', orderNumber: 'SC1' }, limits: { subject: 150, body: 10000 },
  history: [{ id: 't2', version: 2, status: 'PENDING_APPROVAL' }, { id: 't1', version: 1, status: 'APPROVED' }],
  preview: { subject: 'Order SC1', body: 'Hello Asha', length: 10, problems: {} }, updatedAt: '2026-12-01', ...over,
});

describe('notifications', () => {
  it('switches an event channel off, and never lets the sign-in code be switched off', async () => {
    const calls = mockApi({ 'GET /admin/notifications/events': () => ({ data: events }), 'PATCH /admin/notifications/events/order.confirmed': () => ({ data: events[1] }) });
    renderWithApp(<NotificationsPage />, { permissions: ['notifications.view', 'notifications.manage'], route: '/notifications?tab=events' });
    const otpRow = (await screen.findByText('One-time sign-in code')).closest('tr');
    expect(within(otpRow).getByRole('checkbox', { name: 'Send One-time sign-in code' })).toBeDisabled();
    const orderRow = screen.getByText('Order confirmation').closest('tr');
    expect(within(orderRow).getByRole('link', { name: 'v2 pending approval' })).toHaveAttribute('href', '/notifications/templates/o-sms-2');
    await userEvent.click(within(orderRow).getByRole('checkbox', { name: 'SMS' }));
    await waitFor(() => expect(calls.find((c) => c.key === 'PATCH /admin/notifications/events/order.confirmed')?.body).toEqual({ channels: ['EMAIL', 'IN_APP'] }));
  });

  it('is read-only without notifications.manage', async () => {
    mockApi({ 'GET /admin/notifications/events': () => ({ data: events }) });
    renderWithApp(<NotificationsPage />, { permissions: ['notifications.view'], route: '/notifications?tab=events' });
    const orderRow = (await screen.findByText('Order confirmation')).closest('tr');
    expect(within(orderRow).getByRole('checkbox', { name: 'SMS' })).toBeDisabled();
  });

  it('lets someone other than the author approve wording, and not the author', async () => {
    const calls = mockApi({ 'GET /admin/notifications/templates/t2': () => ({ data: template() }), 'POST /admin/notifications/templates/t2/approve': () => ({ data: template({ status: 'APPROVED' }) }) });
    const view = renderWithApp(<Routes><Route path="/notifications/templates/:id" element={<TemplatePage />} /></Routes>, { permissions: ['notifications.view', 'notifications.approve'], route: '/notifications/templates/t2' });
    await userEvent.click(await screen.findByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(calls.some((c) => c.key === 'POST /admin/notifications/templates/t2/approve')).toBe(true));
    view.unmount();

    mockApi({ 'GET /admin/notifications/templates/t2': () => ({ data: template({ createdBy: { id: 'me', name: 'Test Admin' } }) }) });
    renderWithApp(<Routes><Route path="/notifications/templates/:id" element={<TemplatePage />} /></Routes>, { permissions: ['notifications.view', 'notifications.manage', 'notifications.approve'], route: '/notifications/templates/t2' });
    expect(await screen.findByText(/someone else with approval rights must approve it/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Withdraw' })).toBeInTheDocument();
  });

  it('sends a failed message again from the delivery log', async () => {
    const row = { id: 'n1', channel: 'EMAIL', event: 'order.confirmed', status: 'FAILED', recipient: 'as***@example.in', person: { id: 'c1', name: 'Asha' }, subject: 'Order SC1 confirmed', attempts: 5, maxAttempts: 5, lastError: '550 mailbox unavailable', createdAt: '2026-12-01' };
    const calls = mockApi({
      'GET /admin/notifications/log': () => ({ data: [row], meta: { pagination: { page: 1, pageSize: 50, total: 1, totalPages: 1 } } }),
      'GET /admin/notifications/log/n1': () => ({ data: { ...row, body: 'Hello Asha', template: null, attemptsLog: [{ attempt: 1, provider: 'smtp', outcome: 'FAILED', error: '550 mailbox unavailable', at: '2026-12-01' }] } }),
      'POST /admin/notifications/log/n1/retry': () => ({ data: { ...row, status: 'QUEUED', attemptsLog: [] } }),
    });
    renderWithApp(<NotificationsPage />, { permissions: ['notifications.view', 'notifications.manage'], route: '/notifications?tab=log&status=FAILED' });
    await userEvent.click(await screen.findByRole('button', { name: 'Order SC1 confirmed' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Send again' }));
    await waitFor(() => expect(calls.some((c) => c.key === 'POST /admin/notifications/log/n1/retry')).toBe(true));
    expect(calls.find((c) => c.key === 'GET /admin/notifications/log').url.searchParams.get('status')).toBe('FAILED');
  });
});

describe('enquiry quotations', () => {
  it('drafts a quotation in rupees and marks it sent', async () => {
    const base = { id: 'e1', reference: 'ENQ-1', company: 'Acme', name: 'Ravi', email: 'r@acme.example', status: 'IN_PROGRESS', createdAt: '2026-12-01', notes: [], assignedTo: null };
    let enquiry = { ...base, quotations: [] };
    const calls = mockApi({
      'GET /admin/enquiries/e1': () => ({ data: enquiry }),
      'GET /admin/assignees': () => ({ data: [] }),
      'POST /admin/enquiries/e1/quotations': () => {
        enquiry = { ...base, quotations: [{ id: 'q1', number: 'QT5001', version: 1, status: 'DRAFT', amountMinor: 12_500_050, validUntil: '2099-01-01', summary: '200 gift boxes' }] };
        return [201, { data: enquiry.quotations[0] }];
      },
      'POST /admin/quotations/q1/send': () => ({ data: { ...enquiry.quotations[0], status: 'SENT' } }),
    });
    renderWithApp(<Routes><Route path="/enquiries/:id" element={<EnquiryPage />} /></Routes>, { permissions: ['enquiries.manage'], route: '/enquiries/e1' });
    await userEvent.click(await screen.findByRole('button', { name: 'Draft a quotation' }));
    await userEvent.type(screen.getByLabelText(/Amount/), '1,25,000.50');
    await userEvent.type(screen.getByLabelText(/What is quoted/), '200 gift boxes');
    await userEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(calls.find((c) => c.key === 'POST /admin/enquiries/e1/quotations')?.body).toMatchObject({ amountMinor: 12_500_050, summary: '200 gift boxes', terms: null }));
    await userEvent.click(await screen.findByRole('button', { name: 'Mark as sent' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Mark as sent' }));
    await waitFor(() => expect(calls.some((c) => c.key === 'POST /admin/quotations/q1/send')).toBe(true));
  });
});
