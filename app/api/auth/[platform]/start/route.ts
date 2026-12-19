import { NextResponse } from 'next/server';
import { getProvider } from '@/lib/platforms';
import { canSyncWith } from '@/lib/platforms/types';
import { connectEnabled } from '@/lib/connect';
import { NONCE_COOKIE, cookieOptions, makeLoginState, newNonce, safeNext } from '@/lib/socialLogin';

/**
 * The "Log in with TikTok / Instagram" buttons. For TikTok, ?as=creator also asks to read their public videos, so their
 * map can fill itself; everyone else is only asked who they are. Until a platform approves the app, it turns away
 * everyone except its test accounts.
 */
export async function GET(request: Request, { params }: { params: Promise<{ platform: string }> }) {
  const { platform } = await params;
  const url = new URL(request.url);
  const provider = getProvider(platform);
  if (!provider?.oauth || !connectEnabled(provider)) return NextResponse.redirect(new URL(`/login/${provider ? provider.id : 'tiktok'}?problem=off`, url.origin));

  const creator = url.searchParams.get('as') === 'creator' && canSyncWith(provider);
  const nonce = newNonce();
  const state = makeLoginState(provider.id, nonce, { next: safeNext(url.searchParams.get('next')), creator });
  const res = NextResponse.redirect(provider.oauth.authorizeUrl(request, state, !creator));
  res.cookies.set(NONCE_COOKIE, nonce, cookieOptions(600));
  res.headers.set('Cache-Control', 'no-store');
  return res;
}
