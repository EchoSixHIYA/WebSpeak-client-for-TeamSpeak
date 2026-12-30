// Browsers may throw even when reading window.localStorage. Preferences are optional.
export const preferenceStorage = {
  getItem(key: string): string | null {
    try { return localStorage.getItem(key); } catch { return null; }
  },
  setItem(key: string, value: string): void {
    try { localStorage.setItem(key, value); } catch { /* Keep the in-memory choice. */ }
  },
  removeItem(key: string): void {
    try { localStorage.removeItem(key); } catch { /* Storage is unavailable. */ }
  },
};
