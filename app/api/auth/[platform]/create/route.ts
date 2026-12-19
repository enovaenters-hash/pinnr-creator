import { randomBytes } from 'crypto';
import { NextResponse, type NextRequest } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabaseAdmin';
import { getProvider } from '@/lib/platforms';
import { allow, clientKey } from '@/lib/rateLimit';
import { cleanRef } from '@/lib/referral';
import { PENDING_COOKIE, addCreatorProfile, findLoginUser, linkLogin, openPending, saveConnectionIfCreator, signInToken } from '@/lib/socialLogin';
import { placeholderEmail } from '@/lib/socialOnly';
import { canSyncWith } from '@/lib/platforms/types';

/**
 * New to POVGo, signing up with TikTok or Instagram: no email or password, the platform is how they prove who they are.
 *   POST { code, creator? }  ->  { token }  a single-use sign-in token for the new account
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ platform: string }> }) {
  const { platform } = await params;
  const headers = { 'Cache-Control': 'no-store' };
  const fail = (error: string, status: number, field?: string) => NextResponse.json({ error, field }, { status, headers });
  if (!allow(`social-signup:${clientKey(request)}`, 20, 3_600_000)) return fail('Too many tries. Please wait a while and try again.', 429);

  const admin = getSupabaseAdmin();
  const provider = getProvider(platform);
  if (!admin || !provider) return fail('That login isn’t switched on yet.', 503);
  const pending = openPending(request.cookies.get(PENDING_COOKIE)?.value);
  if (!pending || pending.platform !== provider.id) return fail(`That took a little too long. Please sign up with ${provider.label} again.`, 410);
  const { profile } = pending;

  const body = (await request.json().catch(() => ({}))) as { code?: string; creator?: boolean };
  const code = cleanRef(body.code);
  const { data: ok, error: codeErr } = await admin.rpc('check_referral_code', { p_code: code });
  if (codeErr) return fail('Something went wrong. Please try again.', 500);
  if (!ok) return fail('That code isn’t valid. Check it with the person who invited you.', 400, 'code');

  try {
    // Tapped twice, or finished in another tab: just sign in to the account that exists.
    let userId = await findLoginUser(admin, provider.id, profile.externalId);
    let creatorTaken = false;
    if (!userId) {
      const name = (profile.displayName || profile.handle || 'Friend').slice(0, 40);
      const made = await admin.auth.admin.createUser({
        email: placeholderEmail(provider.id, randomBytes(12).toString('hex')), password: randomBytes(32).toString('base64url'),
        email_confirm: true, user_metadata: { display_name: name, referral_code: code },
      });
      if (made.error || !made.data.user) return fail('Couldn’t create your account. Please try again.', 500);
      userId = made.data.user.id;
      if (!(await linkLogin(admin, userId, provider.id, profile))) {
        await admin.auth.admin.deleteUser(userId); // lost a race with another tap; don't leave an account nobody can open
        return fail(`Please log in with ${provider.label} again.`, 409);
      }
      if (body.creator && canSyncWith(provider)) creatorTaken = !(await addCreatorProfile(admin, userId, profile));
      await saveConnectionIfCreator(admin, userId, provider, profile);
    }
    const token = await signInToken(admin, userId);
    if (!token) return fail(`Your account is ready. Please log in with ${provider.label}.`, 500);
    const res = NextResponse.json({ token, creatorTaken, next: pending.next }, { headers });
    res.cookies.set(PENDING_COOKIE, '', { path: '/api', maxAge: 0 });
    return res;
  } catch (e) {
    console.error('TikTok signup failed:', (e as Error).message);
    return fail('Something went wrong. Please try again.', 500);
  }
}
