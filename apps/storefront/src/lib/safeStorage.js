/**
 * localStorage that never throws. In private windows, with blocked site data, or during
 * previews/thumbnail capture the accessor can throw; the app must still work (just not persist).
 */
export const safeStorage = {
  getItem(name) {
    try {
      return window.localStorage.getItem(name);
    } catch {
      return null;
    }
  },
  setItem(name, value) {
    try {
      window.localStorage.setItem(name, value);
    } catch {
      /* ignore: persistence is a convenience */
    }
  },
  removeItem(name) {
    try {
      window.localStorage.removeItem(name);
    } catch {
      /* ignore */
    }
  },
};
