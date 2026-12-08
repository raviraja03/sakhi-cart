import { screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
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
