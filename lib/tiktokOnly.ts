/**
 * People who sign up with TikTok don't give an email (TikTok doesn't share one). The login system still needs an
 * address on file, so they get a made-up one on a domain of ours that receives no mail. Never show it or write to it.
 */
const DOMAIN = '@users.povgosocial.com';

export const placeholderEmail = (id: string) => `tiktok-${id}${DOMAIN}`;
export const isTikTokOnly = (email: string | null | undefined) => Boolean(email?.toLowerCase().endsWith(DOMAIN));
