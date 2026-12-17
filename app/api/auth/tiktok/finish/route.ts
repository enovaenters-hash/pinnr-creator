import { NextResponse, type NextRequest } from 'next/server';
import { getRequestUser } from '@/lib/supabase';
import { getSupabaseAdmin } from '@/lib/supabaseAdmin';
import { getProvider } from '@/lib/platforms';
import { PENDING_COOKIE, linkLogin, openPending, saveConnectionIfCreator } from '@/lib/socialLogin';

/** Link the waiting TikTok account to the POVGo account the person just signed in to. */
export async function POST(request: NextRequest) {
  const fail = (error: string, status: number) => NextResponse.json({ error }, { status, headers: { 'Cache-Control': 'no-store' } });
  const auth = await getRequestUser(request);
  if (!auth) return fail('Please sign in again.', 401);
  const admin = getSupabaseAdmin();
  const provider = getProvider('tiktok');
  if (!admin || !provider) return fail('TikTok login isn’t switched on yet.', 503);
  const pending = openPending(request.cookies.get(PENDING_COOKIE)?.value);
  if (!pending) return fail('That took a little too long. Please log in with TikTok again.', 410);

  const { profile } = pending;
  if (!(await linkLogin(admin, auth.user.id, provider.id, profile))) {
    return fail('That TikTok account already logs in to a different POVGo account.', 409);
  }

  const connected = await saveConnectionIfCreator(admin, auth.user.id, provider, profile);

  const res = NextResponse.json({ ok: true, connected, next: pending.next }, { headers: { 'Cache-Control': 'no-store' } });
  res.cookies.set(PENDING_COOKIE, '', { path: '/api', maxAge: 0 });
  return res;
}
