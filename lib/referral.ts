import { shareUrl } from '@/lib/brand';

const KEY = 'povgo_ref_v1';
const KEEP_MS = 90 * 24 * 3600 * 1000; // a link stays remembered for 90 days

/** Letters and numbers only, uppercase, at most 20 (the same shape the database accepts). */
export const cleanRef = (s: string | null | undefined) => (s ?? '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 20);

/** Remember the code from a referral link so signup can use it later, even after browsing around. */
export function rememberRef(code: string) {
  const c = cleanRef(code);
  if (c.length < 3) return;
  try { localStorage.setItem(KEY, JSON.stringify({ c, t: Date.now() })); } catch { /* private mode: the link still works on the same page */ }
}

/** The code this visitor arrived with, or ''. */
export function savedRef(): string {
  try {
    const j = JSON.parse(localStorage.getItem(KEY) || 'null') as { c?: string; t?: number } | null;
    if (!j?.c || !j.t || Date.now() - j.t > KEEP_MS) return '';
    const c = cleanRef(j.c);
    return c.length >= 3 ? c : '';
  } catch { return ''; }
}

/** The link a creator shares. Opens the site, and the code is counted when the guest joins. */
export const referralLink = (code: string) => shareUrl(`/?ref=${encodeURIComponent(cleanRef(code))}`);
