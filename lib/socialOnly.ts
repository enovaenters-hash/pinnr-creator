/**
 * People who sign up with TikTok or Instagram don't give an email (neither platform shares one). The login system still
 * needs an address on file, so they get a made-up one on a domain of ours that receives no mail, named after the
 * platform they joined with. Never show it or write to it.
 */
const DOMAIN = '@users.povgosocial.com';
const LABELS: Record<string, string> = { tiktok: 'TikTok', instagram: 'Instagram' };

export const placeholderEmail = (platform: string, id: string) => `${platform}-${id}${DOMAIN}`;

/** "TikTok" or "Instagram" for an account that signs in only with that platform, otherwise null. */
export function socialOnlyPlatform(email: string | null | undefined): string | null {
  const e = email?.toLowerCase() ?? '';
  if (!e.endsWith(DOMAIN)) return null;
  return LABELS[e.split('-')[0]] ?? 'TikTok';
}
