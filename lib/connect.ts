import { createHmac, timingSafeEqual } from 'crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { ConnectTokens, PlatformProvider } from './platforms/types';

/** Server-only helpers for "Connect your account" (shared by every platform). */

const secret = () => process.env.SUPABASE_SERVICE_ROLE_KEY ?? '';
const b64 = (s: string) => Buffer.from(s).toString('base64url');
const sign = (payload: string) => createHmac('sha256', secret()).update(payload).digest('base64url');

/**
 * A signed, 10-minute "state" that ties the round-trip through the platform back to this creator AND to the browser
 * that started it (its nonce must match a cookie), so nobody can be tricked into connecting to someone else's account.
 */
export function makeState(creatorId: string, platform: string, nonce: string): string {
  const payload = b64(JSON.stringify({ u: creatorId, p: platform, e: Date.now() + 10 * 60_000, n: nonce }));
  return `${payload}.${sign(payload)}`;
}

export function readState(state: string | null, platform: string, nonce: string | undefined): string | null {
  if (!state || !nonce || !secret()) return null;
  const [payload, sig] = state.split('.');
  if (!payload || !sig) return null;
  const want = Buffer.from(sign(payload));
  const got = Buffer.from(sig);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  try {
    const { u, p, e, n } = JSON.parse(Buffer.from(payload, 'base64url').toString());
    return p === platform && n === nonce && typeof u === 'string' && typeof e === 'number' && e > Date.now() ? u : null;
  } catch { return null; }
}

/** Connected and usable? Connecting needs the platform's keys AND the service-role key. */
export const connectEnabled = (provider: PlatformProvider) =>
  Boolean(provider.oauth?.configured() && process.env.SUPABASE_SERVICE_ROLE_KEY);

/** Everyone may see this platform's login buttons (set after the platform approves the app): CONNECT_PUBLIC for TikTok,
 *  INSTAGRAM_PUBLIC for Instagram. */
export const loginOpen = (provider: PlatformProvider) =>
  process.env[provider.id === 'tiktok' ? 'CONNECT_PUBLIC' : `${provider.id.toUpperCase()}_PUBLIC`] === 'true';

/** POVGo accounts (by id) that may test connecting before approval, besides admins. */
const CONNECT_TESTERS = new Set(['2d154d99-ffe9-4148-948d-d4a07e742dd6']); // @andreco2689

/**
 * Who may connect right now. Until TikTok approves the app only its test accounts can log in, so the
 * button is limited to POVGo admins and the testers above. Set CONNECT_PUBLIC=true in Vercel after approval to open it to every creator.
 */
export async function canConnect(admin: SupabaseClient | null, userId: string): Promise<boolean> {
  if (process.env.CONNECT_PUBLIC === 'true' || CONNECT_TESTERS.has(userId)) return true;
  if (!admin) return false;
  const { data } = await admin.from('admins').select('user_id').eq('user_id', userId).maybeSingle();
  return Boolean(data);
}

/**
 * A working access token for this creator and platform, refreshed (and saved) when it is about to
 * expire. Returns null if they haven't connected, or the connection can no longer be renewed.
 */
export async function freshAccessToken(
  admin: SupabaseClient, creatorId: string, provider: PlatformProvider,
): Promise<string | null> {
  if (!provider.oauth) return null;
  const { data: row } = await admin.from('social_connections').select('*')
    .eq('creator_id', creatorId).eq('platform', provider.id).maybeSingle();
  if (!row) return null;

  if (new Date(row.expires_at).getTime() - Date.now() > 10 * 60_000) return row.access_token as string;

  try {
    const t: ConnectTokens = await provider.oauth.refresh(row.refresh_token as string);
    await admin.from('social_connections').update({
      access_token: t.accessToken, refresh_token: t.refreshToken, expires_at: t.expiresAt,
      refresh_expires_at: t.refreshExpiresAt, scope: t.scope, updated_at: new Date().toISOString(),
    }).eq('creator_id', creatorId).eq('platform', provider.id);
    return t.accessToken;
  } catch {
    return null;
  }
}
