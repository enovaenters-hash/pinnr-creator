import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { canSyncWith, type ConnectedProfile, type PlatformProvider } from './platforms/types';

/**
 * Server-only helpers for "Log in with TikTok" / "Log in with Instagram".
 *
 * The round trip: /api/auth/tiktok/start sets a cookie and sends the browser to TikTok; TikTok returns to the
 * same callback as "Connect TikTok". A TikTok account we know signs straight in. One we don't know is kept for
 * 30 minutes in an encrypted, httpOnly cookie while the person confirms a new account or signs in to the one they have.
 */

export const NONCE_COOKIE = 'pg_oauth';
export const PENDING_COOKIE = 'pg_tiktok_pending';
const PENDING_MS = 30 * 60_000;

const secret = () => process.env.SUPABASE_SERVICE_ROLE_KEY ?? '';
const key = (use: string) => createHash('sha256').update(`povgo:${use}:${secret()}`).digest();
const same = (a: string, b: string) => {
  const x = Buffer.from(a); const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

export const cookieOptions = (maxAgeSeconds: number) =>
  ({ httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax' as const, path: '/api', maxAge: maxAgeSeconds });

export const newNonce = () => randomBytes(16).toString('base64url');

/** Only ever send people to a page on this site. */
export const safeNext = (next: string | null | undefined) =>
  next && /^\/(?![/\\])[^\\\s]*$/.test(next) ? next.slice(0, 300) : null;

// ── State: signed, 10 minutes, and only valid in the browser that started (its nonce must match the cookie) ──
/** `link`: a signed-in POVGo user adding this platform to their account ("Claim your handle"). */
export interface LoginState { next: string | null; creator: boolean; link?: string | null }

const sign = (p: string) => createHmac('sha256', key('login-state')).update(p).digest('base64url');

export function makeLoginState(platform: string, nonce: string, s: LoginState): string {
  const p = Buffer.from(JSON.stringify({ k: 'login', p: platform, n: nonce, x: s.next, c: s.creator, l: s.link ?? null, e: Date.now() + 10 * 60_000 })).toString('base64url');
  return `L.${p}.${sign(p)}`;
}

export const isLoginState = (state: string | null) => Boolean(state?.startsWith('L.'));

export function readLoginState(state: string | null, platform: string, nonce: string | undefined): LoginState | null {
  if (!state || !nonce || !secret()) return null;
  const [tag, p, sig] = state.split('.');
  if (tag !== 'L' || !p || !sig || !same(sign(p), sig)) return null;
  try {
    const d = JSON.parse(Buffer.from(p, 'base64url').toString());
    if (d.k !== 'login' || d.p !== platform || typeof d.n !== 'string' || !same(d.n, nonce) || !(d.e > Date.now())) return null;
    return { next: safeNext(d.x), creator: Boolean(d.c), link: typeof d.l === 'string' ? d.l : null };
  } catch { return null; }
}

// ── The TikTok account waiting to be linked ──
export interface Pending { platform: string; profile: ConnectedProfile; next: string | null; creator: boolean }

export function sealPending(p: Pending): string {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key('login-pending'), iv);
  const body = Buffer.concat([c.update(JSON.stringify({ ...p, e: Date.now() + PENDING_MS })), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]).toString('base64url');
}

export function openPending(sealed: string | undefined): Pending | null {
  if (!sealed || !secret()) return null;
  try {
    const raw = Buffer.from(sealed, 'base64url');
    const d = createDecipheriv('aes-256-gcm', key('login-pending'), raw.subarray(0, 12), { authTagLength: 16 });
    d.setAuthTag(raw.subarray(12, 28));
    const { e, ...p } = JSON.parse(Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString());
    return e > Date.now() ? (p as Pending) : null;
  } catch { return null; }
}

export const pendingCookie = () => cookieOptions(PENDING_MS / 1000);

// ── Database ──

/** The POVGo user this TikTok account signs in as: linked for login, or connected from the creator dashboard. */
export async function findLoginUser(admin: SupabaseClient, platform: string, externalId: string): Promise<string | null> {
  const login = await admin.from('social_logins').select('user_id')
    .eq('platform', platform).eq('external_id', externalId).maybeSingle();
  if (login.error) throw new Error('Login isn’t ready.');
  if (login.data) return login.data.user_id as string;
  const conn = await admin.from('social_connections').select('creator_id')
    .eq('platform', platform).eq('external_id', externalId).maybeSingle();
  if (conn.error) throw new Error('Login isn’t ready.');
  return (conn.data?.creator_id as string | undefined) ?? null;
}

/** Let this TikTok account sign in to this POVGo user. False when it already signs in to a different one. */
export async function linkLogin(admin: SupabaseClient, userId: string, platform: string, p: ConnectedProfile): Promise<boolean> {
  const { error } = await admin.from('social_logins').upsert(
    { user_id: userId, platform, external_id: p.externalId, handle: p.handle }, { onConflict: 'user_id,platform' });
  return !error;
}

const canSync = (p: ConnectedProfile) => (p.tokens.scope ?? '').split(/[,\s]+/).includes('video.list');

/**
 * If this user is the creator for this exact handle and TikTok let us read their videos, also save the sync
 * connection (what "Connect TikTok" does). A login without that permission never replaces a working connection.
 */
export async function saveConnectionIfCreator(
  admin: SupabaseClient, userId: string, provider: PlatformProvider, p: ConnectedProfile,
): Promise<boolean> {
  if (!canSyncWith(provider) || !p.handle || !canSync(p)) return false;
  const { data } = await admin.from('creators').select('id').eq('id', userId).eq(provider.handleColumn, p.handle).maybeSingle();
  if (!data) return false;
  const { error } = await admin.from('social_connections').upsert({
    creator_id: userId, platform: provider.id, external_id: p.externalId, handle: p.handle,
    access_token: p.tokens.accessToken, refresh_token: p.tokens.refreshToken, expires_at: p.tokens.expiresAt,
    refresh_expires_at: p.tokens.refreshExpiresAt, scope: p.tokens.scope, updated_at: new Date().toISOString(),
  }, { onConflict: 'creator_id,platform' });
  if (error) return false;
  await admin.from('creator_verified').upsert({ creator_id: userId, platform: provider.id }, { onConflict: 'creator_id,platform' });
  if (p.avatarUrl) await admin.from('creators').update({ avatar_url: p.avatarUrl }).eq('id', userId);
  return true;
}

/** Open a creator profile for the handle TikTok vouched for. False when another account already has that handle. */
export async function addCreatorProfile(admin: SupabaseClient, userId: string, p: ConnectedProfile): Promise<boolean> {
  if (!p.handle) return false;
  const { data: mine } = await admin.from('creators').select('id').eq('id', userId).maybeSingle();
  if (mine) return true;
  const { error } = await admin.from('creators').insert({
    id: userId, tiktok_username: p.handle, display_name: p.displayName || p.handle, avatar_url: p.avatarUrl,
  });
  return !error;
}

/** A single-use token the browser swaps for a session. Nothing is emailed. */
export async function signInToken(admin: SupabaseClient, userId: string): Promise<string | null> {
  const { data } = await admin.auth.admin.getUserById(userId);
  if (!data?.user?.email || !data.user.email_confirmed_at) return null;
  const link = await admin.auth.admin.generateLink({ type: 'magiclink', email: data.user.email });
  return link.data?.properties?.hashed_token ?? null;
}
