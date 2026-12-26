import { act, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { useLangStore } from '../../i18n/langStore.js';
import { renderRoute, resetClientState } from '../../tests/renderRoute.jsx';

const T = { timeout: 20000 };
beforeEach(resetClientState);

// Tests run without VITE_API_BASE_URL, exactly like the Milestone 1 demo build.
describe('authentication pages without a backend', () => {
  it('sign-in explains that accounts are not switched on', async () => {
    renderRoute('/sign-in');
    expect(await screen.findByRole('heading', { level: 1, name: 'Sign in' }, T)).toBeInTheDocument();
    expect(await screen.findByText(/not switched on in this demo/i, {}, T)).toBeInTheDocument();
    expect(screen.queryByLabelText(/password/i)).toBeNull();
  });

  it('sign-up explains that accounts are not switched on', async () => {
    renderRoute('/sign-up');
    expect(await screen.findByText(/accounts are not switched on/i, {}, T)).toBeInTheDocument();
  });

  it('profile sends a signed-out visitor to sign-in (convenience only; the API enforces access)', async () => {
    renderRoute('/account/profile');
    expect(await screen.findByRole('heading', { level: 1, name: 'Sign in' }, T)).toBeInTheDocument();
  });

  it('the demo account page is unchanged', async () => {
    renderRoute('/account');
    expect(await screen.findByRole('heading', { level: 1, name: 'Your Account (demo)' }, T)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /^sign in$/i })).toBeNull();
  });
});

describe('seller and staff pages without a backend', () => {
  it.each([
    ['/seller/sign-in', 'Seller sign in', /not switched on in this demo/i],
    ['/seller/sign-up', 'Start a seller application', /not open in this demo/i],
  ])('%s explains that it is not available', async (path, heading, text) => {
    renderRoute(path);
    expect(await screen.findByRole('heading', { level: 1, name: heading }, T)).toBeInTheDocument();
    expect(await screen.findByText(text, {}, T)).toBeInTheDocument();
  });

  // Phase 7.2 (D-06): the seller sign-in page follows the visitor's language, like seller sign-up.
  it('/seller/sign-in is in Hindi when the visitor reads Hindi', async () => {
    act(() => useLangStore.getState().setLang('hi'));
    renderRoute('/seller/sign-in');
    expect(await screen.findByRole('heading', { level: 1, name: 'विक्रेता साइन इन' }, T)).toBeInTheDocument();
    expect(await screen.findByText('इस डेमो में विक्रेता पोर्टल चालू नहीं है', {}, T)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'पढ़ें कि बिक्री कैसे होती है' })).toHaveAttribute('href', '/become-a-seller');
    expect(screen.queryByText(/Seller sign in|Seller portal|not switched on/)).toBeNull();
  });

  it.each([
    ['/seller/application', 'Seller sign in'],
    ['/seller/profile', 'Seller sign in'],
    ['/seller', 'Seller sign in'],
    ['/seller/orders', 'Seller sign in'],
    ['/seller/earnings', 'Seller sign in'],
  ])('%s sends a signed-out visitor to sign-in', async (path, heading) => {
    renderRoute(path);
    expect(await screen.findByRole('heading', { level: 1, name: heading }, T)).toBeInTheDocument();
  });

  it.each(['/admin/sign-in', '/admin/sellers/11111111-1111-4111-8111-111111111111'])('%s says the admin panel has moved', async (path) => {
    renderRoute(path);
    expect(await screen.findByRole('heading', { level: 1, name: 'The admin panel has moved' }, T)).toBeInTheDocument();
  });

  it('Become a Seller keeps the Milestone 1 demo form when no backend is configured', async () => {
    renderRoute('/become-a-seller');
    expect(await screen.findByText(/this is a demo form/i, {}, T)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /start your application/i })).toBeNull();
  });
});
