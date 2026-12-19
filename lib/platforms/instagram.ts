import type { ConnectedProfile, OAuthSupport, PlatformProvider } from './types';

/**
 * Instagram, through Meta's "Instagram API with Instagram Login" (Business Login for Instagram).
 * Only Instagram professional accounts (Creator or Business) can use it: Meta shut down the API for personal
 * accounts in December 2024, so this is a login for creators and businesses, not for most fans.
 *
 * For now it is LOGIN ONLY: we learn who they are and let them sign in. We don't keep their tokens or read their posts
 * (`syncs: false`). Turning Reels into map pins needs an Instagram player on the map; that's a later step.
 *
 * Keys (Meta App Dashboard > Instagram > API setup with Instagram login): INSTAGRAM_APP_ID, INSTAGRAM_APP_SECRET.
 * Redirect URI to register there: https://www.povgosocial.com/api/connect/instagram/callback
 */

const GRAPH = 'https://graph.instagram.com/v26.0';
const SCOPE = 'instagram_business_basic';

const redirectUri = (request: Request) =>
  process.env.INSTAGRAM_REDIRECT_URI || `${new URL(request.url).origin}/api/connect/instagram/callback`;

const oauth: OAuthSupport = {
  configured: () => Boolean(process.env.INSTAGRAM_APP_ID && process.env.INSTAGRAM_APP_SECRET),

  authorizeUrl(request, state) {
    const p = new URLSearchParams({
      client_id: process.env.INSTAGRAM_APP_ID!,
      redirect_uri: redirectUri(request),
      response_type: 'code',
      scope: SCOPE,
      state,
    });
    return `https://www.instagram.com/oauth/authorize?${p}`;
  },

  async exchangeCode(code, request): Promise<ConnectedProfile> {
    const res = await fetch('https://api.instagram.com/oauth/access_token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: process.env.INSTAGRAM_APP_ID!,
        client_secret: process.env.INSTAGRAM_APP_SECRET!,
        grant_type: 'authorization_code',
        redirect_uri: redirectUri(request),
        code: code.replace(/#_$/, ''),
      }),
      cache: 'no-store',
    });
    const j = await res.json().catch(() => ({}));
    const t = Array.isArray(j?.data) ? j.data[0] : j; // Meta has returned both shapes
    if (!res.ok || !t?.access_token) throw new Error(j?.error_message || j?.error?.message || `Instagram sign-in failed (HTTP ${res.status})`);

    const me = await fetch(`${GRAPH}/me?${new URLSearchParams({ fields: 'user_id,username,name,profile_picture_url,account_type', access_token: t.access_token })}`, { cache: 'no-store' });
    const u = await me.json().catch(() => ({}));
    if (!me.ok || !(u?.user_id || u?.id)) throw new Error(u?.error?.message || `Couldn't read your Instagram profile (HTTP ${me.status})`);

    return {
      // user_id is the account's own Instagram id (the same for every app), so links survive key changes.
      externalId: String(u.user_id ?? t.user_id ?? u.id),
      handle: u.username ? String(u.username).toLowerCase() : null,
      displayName: u.name || null,
      avatarUrl: u.profile_picture_url || null,
      tokens: { // used only to read the profile above; never stored
        accessToken: t.access_token, refreshToken: '', expiresAt: new Date(Date.now() + 3600_000).toISOString(),
        refreshExpiresAt: null, scope: Array.isArray(t.permissions) ? t.permissions.join(',') : (t.permissions ?? SCOPE),
      },
    };
  },

  async refresh() { throw new Error('Instagram connections aren’t kept yet.'); },
  async fetchOwnVideos() { return []; },
  async revoke() { /* nothing stored */ },
};

export const instagram: PlatformProvider = {
  id: 'instagram',
  label: 'Instagram',
  handleColumn: 'tiktok_username', // unused while syncs is false
  syncs: false,
  async fetchLatest() { throw new Error('Instagram videos can’t be synced yet.'); },
  oauth,
};
