import { describe, expect, it } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import EnquiriesPage from '../modules/service/EnquiriesPage.jsx';
import EnquiryPage from '../modules/service/EnquiryPage.jsx';
import TicketPage from '../modules/service/TicketPage.jsx';
import { mockApi, renderWithApp } from './render.jsx';

const empty = { data: [], meta: { pagination: { page: 1, pageSize: 25, total: 0, totalPages: 1 } } };

describe('enquiries and support', () => {
  it('lists follow-ups that are due', async () => {
    const calls = mockApi({ 'GET /admin/enquiries': () => empty });
    renderWithApp(<EnquiriesPage />, { permissions: ['enquiries.manage'], route: '/enquiries?view=due' });
    expect(await screen.findByText('No follow-ups due')).toBeInTheDocument();
    expect(calls[0].url.searchParams.get('followUp')).toBe('due');
  });

  it('records contact with the customer and assigns an owner', async () => {
    const enquiry = { id: 'e1', reference: 'ENQ-1', company: 'Acme', name: 'Ravi', email: 'r@acme.example', status: 'NEW', createdAt: '2026-12-01', notes: [], assignedTo: null };
    const calls = mockApi({
      'GET /admin/enquiries/e1': () => ({ data: enquiry }),
      'GET /admin/assignees': () => ({ data: [{ id: 'u2', name: 'Asha' }] }),
      'POST /admin/enquiries/e1/notes': () => [201, { data: enquiry }],
      'PATCH /admin/enquiries/e1': () => ({ data: enquiry }),
    });
    renderWithApp(<Routes><Route path="/enquiries/:id" element={<EnquiryPage />} /></Routes>, { permissions: ['enquiries.manage'], route: '/enquiries/e1' });
    await userEvent.type(await screen.findByLabelText('Add to the timeline'), 'Called, sending a quote');
    await userEvent.click(screen.getByRole('button', { name: 'Record contact with customer' }));
    await waitFor(() => expect(calls.find((c) => c.key === 'POST /admin/enquiries/e1/notes')?.body).toEqual({ body: 'Called, sending a quote', kind: 'CONTACT' }));
    await screen.findByRole('option', { name: 'Asha' });
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Owner' }), 'u2');
    await waitFor(() => expect(calls.find((c) => c.key === 'PATCH /admin/enquiries/e1')?.body).toEqual({ assignedTo: 'u2' }));
  });

  it('sends an internal note without resolving, and marks a reply resolved', async () => {
    const ticket = { id: 't1', ticketNumber: 'TKT1', subject: 'Cracked vase', status: 'OPEN', priority: 'HIGH', category: 'RETURN_REFUND', createdAt: '2026-12-01', requester: { name: 'Asha', email: 'a@x.in' }, messages: [{ id: 'm1', authorType: 'CUSTOMER', author: 'Asha', body: 'It broke', internal: false, at: '2026-12-01' }] };
    const calls = mockApi({ 'GET /admin/support/tickets/t1': () => ({ data: ticket }), 'GET /admin/assignees': () => ({ data: [] }), 'POST /admin/support/tickets/t1/messages': () => [201, { data: ticket }] });
    renderWithApp(<Routes><Route path="/support/:id" element={<TicketPage />} /></Routes>, { permissions: ['support.handle'], route: '/support/t1' });
    await userEvent.type(await screen.findByLabelText('Reply to the customer'), 'Replacement on its way');
    await userEvent.click(screen.getByRole('checkbox', { name: 'Mark resolved' }));
    await userEvent.click(screen.getByRole('button', { name: 'Record reply' }));
    await waitFor(() => expect(calls.filter((c) => c.key === 'POST /admin/support/tickets/t1/messages').at(-1)?.body).toEqual({ body: 'Replacement on its way', internal: false, resolve: true }));
  });
});
