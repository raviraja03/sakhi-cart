import { create } from 'zustand';
import { adminClient, authEnabled, customerClient, sellerClient } from '../../data/auth/authClient.js';

/**
 * Who is signed in, as reported by the server. Nothing here is persisted: on every page load the session is
 * restored from the HttpOnly refresh cookie, so a stale or tampered browser cannot claim to be signed in.
 * One store per portal; they are independent.
 */
export function createAuthStore(client) {
  const useStore = create((set, get) => ({
    // 'off' (no backend configured) | 'loading' | 'anonymous' | 'authenticated'
    status: authEnabled ? 'loading' : 'off',
    user: null,

    async restore() {
      if (!authEnabled || get().status !== 'loading') return;
      try {
        const session = await client.refreshSession();
        set(session ? { status: 'authenticated', user: session.user } : { status: 'anonymous', user: null });
      } catch {
        set({ status: 'anonymous', user: null });
      }
    },

    /** Password sign-in for this portal. */
    async signIn(identifier, password) {
      const session = await client.sessionRequest(client.loginPath, { identifier, password });
      set({ status: 'authenticated', user: session.user });
    },

    /** Step 1 of code sign-in. The server answers the same way whether or not the account exists. */
    requestCode: (destination) => client.publicRequest('/auth/otp/send', { method: 'POST', body: { destination, audience: client.audience } }),

    /** Step 2 of code sign-in, and the last step of registration. */
    async verifyCode(purpose, destination, code) {
      const result = await client.sessionRequest('/auth/otp/verify', { purpose, destination, code, audience: client.audience });
      if (result.signedIn) set({ status: 'authenticated', user: result.user });
      return result;
    },

    register: (body) => client.publicRequest(client.audience === 'seller' ? '/auth/seller/register' : '/auth/register', { method: 'POST', body }),

    async signOut() {
      try {
        await client.signOutRequest();
      } finally {
        set({ status: 'anonymous', user: null });
      }
    },

    setUser: (user) => set({ user }),
  }));

  // A refresh that fails for good (revoked, expired, reuse detected) signs the user out of this portal in this tab.
  client.onSessionChange((signedIn) => {
    if (!signedIn) {
      client.setAccessToken(null);
      useStore.setState({ status: 'anonymous', user: null });
    }
  });
  return useStore;
}

export const useAuthStore = createAuthStore(customerClient);
export const useSellerAuthStore = createAuthStore(sellerClient);
export const useAdminAuthStore = createAuthStore(adminClient);

export { customerClient, sellerClient, adminClient };
export const authedRequest = customerClient.authedRequest;
