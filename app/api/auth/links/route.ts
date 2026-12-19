import { NextResponse } from 'next/server';
import { getRequestUser } from '@/lib/supabase';
import { getSupabaseAdmin } from '@/lib/supabaseAdmin';
import { allProviders } from '@/lib/platforms';
import { connectEnabled, loginOpen } from '@/lib/connect';

export const dynamic = 'force-dynamic';

/** The signed-in person's logins: which platforms are linked to their account (with handle), and which could be. */
export async function GET(request: Request) {
  const auth = await getRequestUser(request);
  if (!auth) return NextResponse.json({ error: 'Please sign in again.' }, { status: 401 });
  const admin = getSupabaseAdmin();
  const { data } = admin
    ? await admin.from('social_logins').select('platform, handle, is_primary').eq('user_id', auth.user.id)
    : { data: null };
  const mine = new Map((data ?? []).map((r) => [r.platform as string, (r.handle as string | null) ?? null]));
  // Main account: the one they picked; otherwise TikTok when linked, otherwise whichever is linked.
  const picked = (data ?? []).find((r) => r.is_primary)?.platform as string | undefined;
  const primary = picked ?? (mine.has('tiktok') ? 'tiktok' : (data ?? [])[0]?.platform as string | undefined) ?? null;
  return NextResponse.json({
    primary,
    links: allProviders().filter((p) => p.oauth).map((p) => {
      const ready = connectEnabled(p);
      return { id: p.id, label: p.label, linked: mine.has(p.id), handle: mine.get(p.id) ?? null, primary: p.id === primary, ready, open: ready && loginOpen(p) };
    }),
  }, { headers: { 'Cache-Control': 'no-store' } });
}
