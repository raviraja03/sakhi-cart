import { create } from 'zustand';
import { login, logout, onSessionEnd, refreshSession } from '../lib/api.js';

/** Who is signed in, as the server says. Restored from the HttpOnly refresh cookie on load; nothing is persisted. */
export const useAuth = create((set, get) => ({
  status: 'loading', // 'loading' | 'anonymous' | 'authenticated'
  user: null,
  async restore() {
    if (get().status !== 'loading') return;
    try {
      const session = await refreshSession();
      set(session ? { status: 'authenticated', user: session.user } : { status: 'anonymous', user: null });
    } catch {
      set({ status: 'anonymous', user: null });
    }
  },
  async signIn(identifier, password) {
    const session = await login(identifier, password);
    set({ status: 'authenticated', user: session.user });
  },
  async signOut() {
    try { await logout(); } finally { set({ status: 'anonymous', user: null }); }
  },
}));

onSessionEnd(() => useAuth.setState({ status: 'anonymous', user: null }));

/** True when the signed-in user holds every listed permission (platform permissions only). */
export function useCan() {
  const permissions = useAuth((s) => s.user?.permissions);
  return (...needed) => needed.every((p) => permissions?.includes(p));
}
