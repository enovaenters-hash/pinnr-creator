import { NextResponse } from 'next/server';
import { getRequestUser } from '@/lib/supabase';
import { getSupabaseAdmin } from '@/lib/supabaseAdmin';

/** POST { platform }: make one of the person's linked logins their main account. */
export async function POST(request: Request) {
  const auth = await getRequestUser(request);
  if (!auth) return NextResponse.json({ error: 'Please sign in again.' }, { status: 401 });
  const admin = getSupabaseAdmin();
  if (!admin) return NextResponse.json({ error: 'Not switched on yet.' }, { status: 503 });
  const { platform } = (await request.json().catch(() => ({}))) as { platform?: string };
  const { data: row } = await admin.from('social_logins').select('platform').eq('user_id', auth.user.id).eq('platform', platform ?? '').maybeSingle();
  if (!row) return NextResponse.json({ error: 'Link that account first.' }, { status: 400 });
  await admin.from('social_logins').update({ is_primary: false }).eq('user_id', auth.user.id);
  const { error } = await admin.from('social_logins').update({ is_primary: true }).eq('user_id', auth.user.id).eq('platform', platform!);
  if (error) return NextResponse.json({ error: 'Couldn’t save. Please try again.' }, { status: 500 });
  return NextResponse.json({ ok: true });
}
