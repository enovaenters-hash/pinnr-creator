import { NextResponse } from 'next/server';
import { getProvider } from '@/lib/platforms';
import { connectEnabled } from '@/lib/connect';
import { NONCE_COOKIE, cookieOptions, makeLoginState, newNonce, safeNext } from '@/lib/socialLogin';

/**
 * The "Log in with TikTok" button. ?as=creator also asks to read their public videos, so their map can fill itself;
 * everyone else is only asked who they are. Until TikTok approves the app, TikTok itself turns away everyone
 * except the Sandbox test accounts.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const provider = getProvider('tiktok');
  if (!provider?.oauth || !connectEnabled(provider)) return NextResponse.redirect(new URL('/login/tiktok?problem=off', url.origin));

  const creator = url.searchParams.get('as') === 'creator';
  const nonce = newNonce();
  const state = makeLoginState(provider.id, nonce, { next: safeNext(url.searchParams.get('next')), creator });
  const res = NextResponse.redirect(provider.oauth.authorizeUrl(request, state, !creator));
  res.cookies.set(NONCE_COOKIE, nonce, cookieOptions(600));
  res.headers.set('Cache-Control', 'no-store');
  return res;
}
