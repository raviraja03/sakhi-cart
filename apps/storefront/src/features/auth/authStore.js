import { create } from 'zustand';
import { authEnabled, authedRequest, onSessionChange, publicRequest, refreshSession, sessionRequest, setAccessToken, signOutRequest } from '../../data/auth/authClient.js';

/**
 * Who is signed in, as reported by the server. Nothing here is persisted: on every page load the session is
 * restored from the HttpOnly refresh cookie, so a stale or tampered browser cannot claim to be signed in.
 */
export const useAuthStore = create((set, get) => ({
  // 'off' (no backend configured) | 'loading' | 'anonymous' | 'authenticated'
  status: authEnabled ? 'loading' : 'off',
  user: null,

  async restore() {
    if (!authEnabled || get().status !== 'loading') return;
    try {
      const session = await refreshSession();
      set(session ? { status: 'authenticated', user: session.user } : { status: 'anonymous', user: null });
    } catch {
      set({ status: 'anonymous', user: null });
    }
  },

  /** Password sign-in. */
  async signIn(identifier, password) {
    const session = await sessionRequest('/auth/login', { identifier, password });
    set({ status: 'authenticated', user: session.user });
  },

  /** Step 1 of code sign-in. The server answers the same way whether or not the account exists. */
  requestCode: (destination) => publicRequest('/auth/otp/send', { method: 'POST', body: { destination } }),

  /** Step 2 of code sign-in, and the last step of registration. */
  async verifyCode(purpose, destination, code) {
    const result = await sessionRequest('/auth/otp/verify', { purpose, destination, code });
    if (result.signedIn) set({ status: 'authenticated', user: result.user });
    return result;
  },

  register: (body) => publicRequest('/auth/register', { method: 'POST', body }),

  async signOut() {
    try {
      await signOutRequest();
    } finally {
      set({ status: 'anonymous', user: null });
    }
  },

  setUser: (user) => set({ user }),
}));

// A refresh that fails for good (revoked, expired, reuse detected) signs the user out everywhere in this tab.
onSessionChange((signedIn) => {
  if (!signedIn) {
    setAccessToken(null);
    useAuthStore.setState({ status: 'anonymous', user: null });
  }
});

export { authedRequest };
