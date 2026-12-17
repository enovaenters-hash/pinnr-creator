import { NextResponse, type NextRequest } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabaseAdmin';
import { PENDING_COOKIE, openPending } from '@/lib/socialLogin';

/** Who just came back from TikTok without a linked POVGo account (public profile details only, never tokens). */
export async function GET(request: NextRequest) {
  const headers = { 'Cache-Control': 'no-store' };
  const p = openPending(request.cookies.get(PENDING_COOKIE)?.value);
  const admin = getSupabaseAdmin();
  if (!p || !admin) return NextResponse.json({ pending: null }, { headers });
  const { handle, displayName, avatarUrl } = p.profile;
  const { data: taken } = handle
    ? await admin.from('creators').select('id').eq('tiktok_username', handle).maybeSingle() : { data: null };
  return NextResponse.json({
    pending: { handle, displayName, avatarUrl, taken: Boolean(taken), creator: p.creator, next: p.next },
  }, { headers });
}
