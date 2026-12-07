/** Guest mode: someone browsing the Following page without an account. Only a flag in this browser; nothing is stored on the server. */
const KEY = 'povgo_guest';

export function isGuestFlag(): boolean {
  try { return localStorage.getItem(KEY) === '1'; } catch { return false; }
}
export function setGuestFlag(on: boolean) {
  try { if (on) localStorage.setItem(KEY, '1'); else localStorage.removeItem(KEY); } catch { /* private window */ }
}
