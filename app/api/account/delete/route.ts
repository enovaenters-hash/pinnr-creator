import { NextResponse } from 'next/server';
import { getRequestUser } from '@/lib/supabase';
import { getSupabaseAdmin } from '@/lib/supabaseAdmin';
import { allow, clientKey } from '@/lib/rateLimit';

export const maxDuration = 30;
const HOUR = 3_600_000;

/**
 * Delete the signed-in person's account. Removing the login also removes everything tied to it
 * (creator profile, videos, follows, saved videos, lists, imports) because those tables cascade from the auth user.
 * Needs SUPABASE_SERVICE_ROLE_KEY on the server; without it this answers 503 and the page tells people to email us.
 *   POST { confirm: "DELETE" }  with  Authorization: Bearer <access token>
 */
export async function POST(request: Request) {
  const noStore = { headers: { 'Cache-Control': 'no-store' } };
  if (!allow(`delete-account:${clientKey(request)}`, 5, HOUR)) {
    return NextResponse.json({ error: 'Too many tries. Please wait a while and try again.' }, { status: 429, ...noStore });
  }

  const who = await getRequestUser(request);
  if (!who) return NextResponse.json({ error: 'Please sign in again.' }, { status: 401, ...noStore });

  const body = (await request.json().catch(() => ({}))) as { confirm?: string };
  if (body.confirm !== 'DELETE') return NextResponse.json({ error: 'Type DELETE to confirm.' }, { status: 400, ...noStore });

  const admin = getSupabaseAdmin();
  if (!admin) return NextResponse.json({ error: 'not_configured' }, { status: 503, ...noStore });

  // Never let the site's own admins delete themselves here, so the site can't end up with nobody in charge.
  const { data: isAdmin } = await admin.from('admins').select('user_id').eq('user_id', who.user.id).maybeSingle();
  if (isAdmin) {
    return NextResponse.json({ error: 'This is an admin account, so it can’t be deleted here.' }, { status: 403, ...noStore });
  }

  const { error } = await admin.auth.admin.deleteUser(who.user.id);
  if (error) return NextResponse.json({ error: 'Something went wrong deleting the account. Please try again.' }, { status: 500, ...noStore });
  return NextResponse.json({ ok: true }, noStore);
}
