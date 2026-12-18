import { afterEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

/**
 * My account > Help, notifications and message choices, against a simulated API (live mode). The real route tree is
 * rendered; the session is restored through the refresh endpoint like in the browser.
 */

const ticket = {
  id: 't1', ticketNumber: 'TKT1001', subject: 'Cracked vase', category: 'ORDER', status: 'OPEN', order: { id: 'o1', orderNumber: 'SC1001' }, createdAt: '2026-12-01T10:00:00Z',
  messages: [{ id: 'm1', from: 'YOU', author: 'You', body: 'The vase arrived cracked.', at: '2026-12-01T10:00:00Z', attachments: [{ id: 'a1', fileName: 'crack.png' }] }],
};

function fakeApi(routes) {
  const calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url, init = {}) => {
    const method = init.method ?? 'GET';
    const path = String(url).replace(/^\/api\/v1/, '').split('?')[0];
    const body = init.body instanceof FormData ? init.body : init.body ? JSON.parse(init.body) : undefined;
    calls.push({ method, path, body });
    const handler = routes[`${method} ${path}`];
    if (!handler) return new Response(JSON.stringify({ success: false, error: { code: 'NOT_FOUND', message: 'Not found' } }), { status: 404 });
    const [status, data] = handler(body);
    return new Response(JSON.stringify({ success: status < 400, data, error: status >= 400 ? data : undefined }), { status, headers: { 'Content-Type': 'application/json' } });
  }));
  return calls;
}

const session = { 'POST /auth/refresh': () => [200, { accessToken: 'token', user: { id: 'u1', fullName: 'Asha Verma', email: 'asha@example.in', roles: ['CUSTOMER'] } }] };

async function renderLive(path) {
  vi.stubEnv('VITE_API_BASE_URL', '/api/v1');
  vi.stubEnv('VITE_CATALOGUE_SOURCE', 'api');
  vi.resetModules();
  const { renderRoute } = await import('../../tests/renderRoute.jsx');
  return renderRoute(path);
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe('account: help and support', () => {
  it('opens a request about an order with a photo, then shows the conversation', async () => {
    const calls = fakeApi({
      ...session,
      'GET /me/support/orders': () => [200, [{ id: 'o1', orderNumber: 'SC1001', placedAt: '2026-11-30T10:00:00Z', status: 'DELIVERED' }]],
      'POST /me/support/tickets': () => [201, ticket],
      'GET /me/support/tickets/t1': () => [200, ticket],
    });
    await renderLive('/account/support/new?order=o1');
    expect(await screen.findByRole('combobox', { name: /What is it about/ })).toHaveValue('ORDER');
    await waitFor(() => expect(screen.getByRole('combobox', { name: /Order/ })).toHaveValue('o1'));
    await userEvent.type(screen.getByRole('textbox', { name: /Subject/ }), 'Cracked vase');
    await userEvent.type(screen.getByRole('textbox', { name: /Your message/ }), 'The vase arrived cracked.');
    await userEvent.upload(screen.getByLabelText(/Attachments/), new File(['png'], 'crack.png', { type: 'image/png' }));
    await userEvent.click(screen.getByRole('button', { name: 'Send request' }));

    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.path === '/me/support/tickets')).toBe(true));
    const sent = calls.find((c) => c.method === 'POST' && c.path === '/me/support/tickets').body;
    expect(sent).toBeInstanceOf(FormData);
    expect(Object.fromEntries([...sent.entries()].filter(([k]) => k !== 'files'))).toEqual({ subject: 'Cracked vase', category: 'ORDER', orderId: 'o1', message: 'The vase arrived cracked.' });
    expect(sent.getAll('files').map((f) => f.name)).toEqual(['crack.png']);
    expect(await screen.findByText('The vase arrived cracked.', { selector: 'p' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /crack\.png/ })).toBeInTheDocument();
  });

  it('refuses a file of the wrong type before sending anything', async () => {
    const calls = fakeApi({ ...session, 'GET /me/support/orders': () => [200, []] });
    await renderLive('/account/support/new');
    await userEvent.type(await screen.findByRole('textbox', { name: /Subject/ }), 'A question');
    await userEvent.type(screen.getByRole('textbox', { name: /Your message/ }), 'Is this dupatta silk or cotton?');
    await userEvent.upload(screen.getByLabelText(/Attachments/), new File(['x'], 'notes.docx'), { applyAccept: false });
    await userEvent.click(screen.getByRole('button', { name: 'Send request' }));
    expect(await screen.findByText(/notes\.docx is not a PDF, JPEG, PNG or WebP file/)).toBeInTheDocument();
    expect(calls.some((c) => c.path === '/me/support/tickets')).toBe(false);
  });
});

describe('account: notifications and message choices', () => {
  it('lists notifications and marks them all read', async () => {
    let unread = 1;
    const calls = fakeApi({
      ...session,
      'GET /me/notifications': () => [200, { unread, items: [{ id: 'n1', event: 'order.confirmed', title: 'Order SC1001 confirmed', body: 'Thank you for your order.', entityType: 'order', entityId: 'o1', read: unread === 0, createdAt: '2026-12-01T10:00:00Z' }] }],
      'POST /me/notifications/read-all': () => { unread = 0; return [200, { marked: 1 }]; },
    });
    await renderLive('/account/notifications');
    expect(await screen.findByRole('link', { name: 'Order SC1001 confirmed' })).toHaveAttribute('href', '/account/orders/o1');
    await userEvent.click(screen.getByRole('button', { name: 'Mark all as read' }));
    expect(await screen.findByText('All read.')).toBeInTheDocument();
    expect(calls.some((c) => c.path === '/me/notifications/read-all')).toBe(true);
  });

  it('turns WhatsApp updates on from the profile page', async () => {
    let prefs = { email: true, sms: true, whatsapp: false, essentialNote: 'Order messages are always sent.' };
    const calls = fakeApi({
      ...session,
      'GET /me/communication-preferences': () => [200, prefs],
      'PUT /me/communication-preferences': (body) => { prefs = { ...prefs, ...body }; return [200, prefs]; },
      'GET /me/addresses': () => [200, []],
      'GET /me/sessions': () => [200, []],
      'GET /me/orders': () => [200, []],
    });
    await renderLive('/account/profile');
    const whatsapp = await screen.findByRole('checkbox', { name: /Updates on WhatsApp/ });
    expect(whatsapp).not.toBeChecked();
    await userEvent.click(whatsapp);
    await waitFor(() => expect(calls.find((c) => c.method === 'PUT' && c.path === '/me/communication-preferences')?.body).toEqual({ whatsapp: true }));
    await waitFor(() => expect(screen.getByRole('checkbox', { name: /Updates on WhatsApp/ })).toBeChecked());
  });
});
