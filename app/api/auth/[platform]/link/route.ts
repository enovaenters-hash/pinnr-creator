import { NextResponse } from 'next/server';
import { getRequestUser } from '@/lib/supabase';
import { getProvider } from '@/lib/platforms';
import { connectEnabled } from '@/lib/connect';
import { NONCE_COOKIE, cookieOptions, makeLoginState, newNonce, safeNext } from '@/lib/socialLogin';

/**
 * "Claim your handle": a signed-in person adds TikTok or Instagram as another way to log in to THIS account.
 * POST { next? } -> { url } of the platform's approve page. Only asks who they are, never for their videos.
 */
export async function POST(request: Request, { params }: { params: Promise<{ platform: string }> }) {
  const provider = getProvider((await params).platform);
  if (!provider?.oauth || !connectEnabled(provider)) return NextResponse.json({ error: 'That login isn’t switched on yet.' }, { status: 501 });
  const auth = await getRequestUser(request);
  if (!auth) return NextResponse.json({ error: 'Please sign in again.' }, { status: 401 });
  const body = (await request.json().catch(() => ({}))) as { next?: string };

  const nonce = newNonce();
  const state = makeLoginState(provider.id, nonce, { next: safeNext(body.next), creator: false, link: auth.user.id });
  const res = NextResponse.json({ url: provider.oauth.authorizeUrl(request, state, true) }, { headers: { 'Cache-Control': 'no-store' } });
  res.cookies.set(NONCE_COOKIE, nonce, cookieOptions(600));
  return res;
}
