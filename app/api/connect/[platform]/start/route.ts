import { NextResponse } from 'next/server';
import { getRequestUser } from '@/lib/supabase';
import { getSupabaseAdmin } from '@/lib/supabaseAdmin';
import { getProvider } from '@/lib/platforms';
import { canSyncWith } from '@/lib/platforms/types';
import { NONCE_COOKIE, cookieOptions, newNonce } from '@/lib/socialLogin';
import { canConnect, connectEnabled, makeState } from '@/lib/connect';

/** Step 1: give the browser the platform's "approve POVGo" address for this creator. */
export async function POST(request: Request, { params }: { params: Promise<{ platform: string }> }) {
  const { platform } = await params;
  const provider = getProvider(platform);
  if (!provider?.oauth || !canSyncWith(provider)) return NextResponse.json({ error: 'That platform can’t be connected.' }, { status: 404 });
  if (!connectEnabled(provider)) {
    return NextResponse.json({ error: `${provider.label} login isn’t switched on yet.` }, { status: 501 });
  }

  const auth = await getRequestUser(request);
  if (!auth) return NextResponse.json({ error: 'Please sign in again.' }, { status: 401 });
  if (!(await canConnect(getSupabaseAdmin(), auth.user.id))) {
    return NextResponse.json({ error: `${provider.label} login isn’t open to everyone yet.` }, { status: 403 });
  }
  const { data: creator } = await auth.supabase.from('creators').select('id').eq('id', auth.user.id).maybeSingle();
  if (!creator) return NextResponse.json({ error: 'Set up your creator profile first.' }, { status: 400 });

  const nonce = newNonce();
  const res = NextResponse.json({ url: provider.oauth.authorizeUrl(request, makeState(auth.user.id, provider.id, nonce)) });
  res.cookies.set(NONCE_COOKIE, nonce, cookieOptions(600));
  return res;
}
