import type { ConnectedProfile, OAuthSupport, PlatformProvider } from './types';

/**
 * Instagram, through Meta's "Instagram API with Unified Login" (Facebook Login for Business with a configuration).
 * Meta no longer lets new apps use plain Instagram Login. People log in with Instagram or Facebook, pick a business
 * portfolio, then the Instagram account to share. Only Instagram professional (Creator or Business) accounts work.
 *
 * For now it is LOGIN ONLY: we read who they are once and keep no tokens (`syncs: false`). Turning Reels into map pins
 * (and an Instagram player on the map) is a later step.
 *
 * Settings: the Meta app id and the login configuration id are public (they are in the Login URL), so they default here.
 * Only META_APP_SECRET (App settings > Basic > App secret) must be set in Vercel. Redirect URL registered with Meta:
 * https://www.povgosocial.com/api/connect/instagram/callback
 */

const FB = 'https://graph.facebook.com/v27.0';
const appId = () => process.env.META_APP_ID || '2098972837488216';
const configId = () => process.env.INSTAGRAM_CONFIG_ID || '3543356405850992';

const redirectUri = (request: Request) =>
  process.env.INSTAGRAM_REDIRECT_URI || `${new URL(request.url).origin}/api/connect/instagram/callback`;

async function graph(path: string, token: string) {
  const res = await fetch(`${FB}${path}${path.includes('?') ? '&' : '?'}access_token=${encodeURIComponent(token)}`, { cache: 'no-store' });
  const j = await res.json().catch(() => ({}));
  if (!res.ok || j?.error) throw new Error(j?.error?.message || `Instagram request failed (HTTP ${res.status})`);
  return j;
}

const oauth: OAuthSupport = {
  configured: () => Boolean(process.env.META_APP_SECRET),

  authorizeUrl(request, state) {
    const p = new URLSearchParams({
      client_id: appId(),
      config_id: configId(),
      override_default_response_type: 'true',
      response_type: 'code',
      redirect_uri: redirectUri(request),
      state,
    });
    return `https://www.facebook.com/dialog/oauth?${p}`;
  },

  async exchangeCode(code, request): Promise<ConnectedProfile> {
    const t = await graph(`/oauth/access_token?${new URLSearchParams({
      client_id: appId(), client_secret: process.env.META_APP_SECRET!, redirect_uri: redirectUri(request), code,
    })}`, '').catch((e) => { throw new Error(`Instagram sign-in failed: ${(e as Error).message}`); });
    if (!t?.access_token) throw new Error('Instagram sign-in failed.');

    // The Instagram account they chose to share with POVGo.
    const assigned = await graph('/me/assigned_instagram_accounts', t.access_token);
    const igId = assigned?.data?.[0]?.id;
    if (!igId) throw new Error('No Instagram account was shared. Pick your Instagram creator or business account when asked.');
    const u = await graph(`/${encodeURIComponent(igId)}?fields=id,username,name,profile_picture_url`, t.access_token);

    return {
      externalId: String(u.id ?? igId), // the Instagram account's own id: the same whichever way they log in
      handle: u.username ? String(u.username).toLowerCase() : null,
      displayName: u.name || null,
      avatarUrl: u.profile_picture_url || null,
      tokens: { // used only to read the profile above; never stored
        accessToken: t.access_token, refreshToken: '', expiresAt: new Date(Date.now() + 3600_000).toISOString(),
        refreshExpiresAt: null, scope: 'instagram_basic',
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
