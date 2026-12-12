// Creator links: socials, shop, tip jar. Shared by the dashboard editor and the public creator page.

export type CreatorLink = { id: string; label: string; url: string; position: number };

/** Add https:// when it's missing and accept only real web links. Returns null when it isn't one. */
export function normalizeUrl(input: string): string | null {
  let s = input.trim();
  if (!s || /\s/.test(s)) return null;
  if (!/^[a-z][a-z0-9+.-]*:/i.test(s)) s = `https://${s}`;
  try {
    const u = new URL(s);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    if (!u.hostname.includes('.')) return null;
    return s.length <= 500 ? u.toString() : null;
  } catch { return null; }
}

const ICONS: [RegExp, string][] = [
  [/(^|\.)instagram\.com$/, '📸'],
  [/(^|\.)(youtube\.com|youtu\.be)$/, '▶️'],
  [/(^|\.)(tiktok\.com)$/, '🎵'],
  [/(^|\.)(facebook\.com|fb\.com|fb\.me)$/, '👍'],
  [/(^|\.)(x\.com|twitter\.com)$/, '🐦'],
  [/(^|\.)snapchat\.com$/, '👻'],
  [/(^|\.)(venmo\.com|cash\.app|paypal\.com|paypal\.me|ko-fi\.com|buymeacoffee\.com|patreon\.com|zelle\.com|stripe\.com|gofundme\.com)$/, '💸'],
  [/(^|\.)(etsy\.com|shopify\.com|myshopify\.com|amazon\.com|gumroad\.com|depop\.com)$/, '🛍️'],
];
export function linkIcon(url: string): string {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return ICONS.find(([re]) => re.test(host))?.[1] ?? '🔗';
  } catch { return '🔗'; }
}

/** Quick starts for the editor: label, and the start of the link so they only type their name. */
export const LINK_PRESETS: { label: string; prefix: string }[] = [
  { label: 'Instagram', prefix: 'https://instagram.com/' },
  { label: 'YouTube', prefix: 'https://youtube.com/@' },
  { label: 'Facebook', prefix: 'https://facebook.com/' },
  { label: 'Snapchat', prefix: 'https://snapchat.com/add/' },
  { label: 'Venmo', prefix: 'https://venmo.com/u/' },
  { label: 'Cash App', prefix: 'https://cash.app/$' },
  { label: 'PayPal', prefix: 'https://paypal.me/' },
  { label: 'Website', prefix: 'https://' },
];
