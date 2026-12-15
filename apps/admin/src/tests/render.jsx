import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ToastProvider } from '../components/ui/toast.jsx';
import { useAuth } from '../auth/authStore.js';

/** Renders UI with the app's providers and a signed-in user holding `permissions`. */
export function renderWithApp(ui, { permissions = [], route = '/' } = {}) {
  useAuth.setState({ status: 'authenticated', user: { id: 'me', fullName: 'Test Admin', roles: ['TEST'], permissions } });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <MemoryRouter initialEntries={[route]}>{ui}</MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

/** Replaces fetch with a router of { 'METHOD /path': (url, init) => body | [status, body] }. Unmatched calls fail the test. */
export function mockApi(routes) {
  const calls = [];
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(url, 'http://localhost');
    const key = `${init.method ?? 'GET'} ${u.pathname.replace(/^\/api\/v1/, '')}`;
    calls.push({ key, url: u, body: init.body && typeof init.body === 'string' ? JSON.parse(init.body) : init.body });
    const handler = routes[key];
    if (!handler) throw new Error(`Unexpected request: ${key}`);
    const out = await handler(u, init);
    const [status, body] = Array.isArray(out) ? out : [200, out];
    return new Response(JSON.stringify(status < 400 ? { success: true, ...body } : { success: false, error: body }), { status, headers: { 'Content-Type': 'application/json' } });
  };
  return calls;
}
