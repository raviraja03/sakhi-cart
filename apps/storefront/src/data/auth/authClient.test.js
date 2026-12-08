import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const json = (status, body) => new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const session = (token) => ({ success: true, data: { accessToken: token, user: { id: 'u1' } } });
const fail = (code) => ({ success: false, error: { code, message: code } });

async function load() {
  vi.resetModules();
  vi.stubEnv('VITE_API_BASE_URL', '/api/v1');
  return import('./authClient.js');
}

beforeEach(() => { vi.stubGlobal('fetch', vi.fn()); });
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.resetModules(); }); // drop copies built with the stubbed env so other test files do not inherit them

describe('auth client', () => {
  it('is disabled without VITE_API_BASE_URL', async () => {
    vi.resetModules();
    vi.stubEnv('VITE_API_BASE_URL', '');
    expect((await import('./authClient.js')).authEnabled).toBe(false);
  });

  it('keeps the access token in memory only and always sends cookies', async () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    const client = await load();
    fetch.mockResolvedValueOnce(json(200, session('tok-1')));
    await client.sessionRequest('/auth/login', { identifier: 'a@b.co', password: 'x' });
    expect(client.hasAccessToken()).toBe(true);
    expect(setItem).not.toHaveBeenCalled();
    expect(JSON.stringify(localStorage)).not.toContain('tok-1');
    expect(fetch.mock.calls[0][1].credentials).toBe('include');

    fetch.mockResolvedValueOnce(json(200, { success: true, data: [] }));
    await client.authedRequest('/me/addresses');
    expect(fetch.mock.calls[1][1].headers.Authorization).toBe('Bearer tok-1');
  });

  it('shares one refresh between concurrent 401s and retries each request once', async () => {
    const client = await load();
    client.setAccessToken('old');
    let refreshes = 0;
    fetch.mockImplementation(async (url, init) => {
      if (url.endsWith('/auth/refresh')) { refreshes += 1; return json(200, session('new')); }
      return init.headers.Authorization === 'Bearer new' ? json(200, { success: true, data: { ok: true } }) : json(401, fail('TOKEN_EXPIRED'));
    });
    const results = await Promise.all([client.authedRequest('/me'), client.authedRequest('/me/addresses'), client.authedRequest('/me/orders')]);
    expect(results).toEqual([{ ok: true }, { ok: true }, { ok: true }]);
    expect(refreshes).toBe(1);
  });

  it('signs out when the refresh fails for good, and does not loop', async () => {
    const client = await load();
    const seen = [];
    client.onSessionChange((signedIn) => seen.push(signedIn));
    client.setAccessToken('old');
    fetch.mockImplementation(async (url) => (url.endsWith('/auth/refresh') ? json(401, fail('INVALID_REFRESH_TOKEN')) : json(401, fail('TOKEN_EXPIRED'))));
    await expect(client.authedRequest('/me')).rejects.toMatchObject({ status: 401 });
    expect(client.hasAccessToken()).toBe(false);
    expect(seen).toEqual([false]);
    expect(fetch.mock.calls.filter(([u]) => u.endsWith('/auth/refresh'))).toHaveLength(1);
  });

  it('does not treat a wrong password as an expired session', async () => {
    const client = await load();
    fetch.mockResolvedValue(json(401, fail('INVALID_CREDENTIALS')));
    await expect(client.authedRequest('/me/password', { method: 'POST', body: {} })).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('reports a network failure as a friendly error', async () => {
    const client = await load();
    fetch.mockRejectedValue(new TypeError('Failed to fetch'));
    await expect(client.publicRequest('/auth/otp/send', { method: 'POST', body: {} })).rejects.toMatchObject({ code: 'NETWORK_ERROR' });
  });

  it('forgets the token on sign-out even if the request fails', async () => {
    const client = await load();
    client.setAccessToken('tok');
    fetch.mockRejectedValue(new TypeError('offline'));
    await expect(client.signOutRequest()).rejects.toBeTruthy();
    expect(client.hasAccessToken()).toBe(false);
  });
});

describe('auth client: uploads, downloads and pagination', () => {
  it('lets the browser set the multipart boundary and never JSON-encodes a FormData body', async () => {
    const client = await load();
    client.setAccessToken('tok');
    fetch.mockResolvedValue(json(200, { success: true, data: { ok: true } }));
    const form = new FormData();
    form.append('documentType', 'PAN');
    await client.authedRequest('/seller/application/documents', { method: 'POST', body: form });
    const [, init] = fetch.mock.calls[0];
    expect(init.body).toBe(form);
    expect(init.headers['Content-Type']).toBeUndefined();
    expect(init.headers.Authorization).toBe('Bearer tok');
  });

  it('returns the file and its name from a download, refreshing once on 401', async () => {
    const { customerClient: client } = await load();
    client.setAccessToken('old');
    fetch.mockImplementation(async (url, init) => {
      if (url.endsWith('/auth/refresh')) return json(200, session('new'));
      if (init.headers.Authorization !== 'Bearer new') return json(401, fail('TOKEN_EXPIRED'));
      return new Response('FILEBYTES', { status: 200, headers: { 'Content-Disposition': "attachment; filename=\"document.pdf\"; filename*=UTF-8''id%20card.pdf" } });
    });
    const { blob, filename } = await client.download('/seller/application/documents/1/file');
    expect(filename).toBe('id card.pdf');
    expect(await blob.text()).toBe('FILEBYTES');
  });

  it('surfaces the API error when a download is refused', async () => {
    const { customerClient: client } = await load();
    fetch.mockResolvedValue(json(404, fail('NOT_FOUND')));
    await expect(client.download('/x')).rejects.toMatchObject({ status: 404 });
  });

  it('returns pagination metadata when asked', async () => {
    const client = await load();
    fetch.mockResolvedValue(json(200, { success: true, data: [1, 2], meta: { pagination: { page: 1, totalPages: 3 } } }));
    const result = await client.authedRequest('/admin/sellers', { withMeta: true });
    expect(result).toEqual({ data: [1, 2], meta: { pagination: { page: 1, totalPages: 3 } } });
  });

  it('keeps separate tokens for the customer, seller and admin portals, each with its own refresh audience', async () => {
    vi.resetModules();
    vi.stubEnv('VITE_API_BASE_URL', '/api/v1');
    const { customerClient, sellerClient, adminClient } = await import('./authClient.js');
    fetch.mockResolvedValue(json(200, session('seller-token')));
    await sellerClient.sessionRequest('/auth/seller/login', { identifier: 'a', password: 'b' });
    expect(sellerClient.hasAccessToken()).toBe(true);
    expect(customerClient.hasAccessToken()).toBe(false);
    expect(adminClient.hasAccessToken()).toBe(false);
    fetch.mockResolvedValue(json(200, session('x')));
    await adminClient.refreshSession();
    expect(JSON.parse(fetch.mock.calls.at(-1)[1].body)).toEqual({ audience: 'admin' });
    expect(adminClient.loginPath).toBe('/auth/admin/login');
  });
});
